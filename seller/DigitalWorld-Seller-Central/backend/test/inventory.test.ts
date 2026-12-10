import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { Merchant, Membership, User } from '../src/models/identity.js';
import { Balance, Reservation } from '../src/models/inventory.js';
import { Product, productRecord } from '../src/models/product.js';
import { productFields } from '../src/services/catalog.js';
import { hashPassword } from '../src/services/identity.js';
import { finalizeReservation, releaseExpiredReservations, reserveStock, retryUnique } from '../src/services/inventory.js';
import { startLocalMongo } from './support/local-mongo.js';

const config = parseEnv({ NODE_ENV: 'test' });
const app = createApp(config, () => true, {
    ready: () => true, storeReady: () => true, catalogReady: () => true, inventoryReady: () => true,
});
const password = 'disposable inventory test phrase';
let close: (() => Promise<void>) | undefined;
beforeAll(async () => { close = await startLocalMongo(); });
afterAll(async () => { await close?.(); });

async function seller(address: string) {
    const user = await User.create({ name: 'Fixture seller', email: address, verifiedAt: new Date(), passwordHash: await hashPassword(password) });
    const merchant = await Merchant.create({ name: 'Isolated stock fixture', status: 'approved' });
    await Membership.create({ userId: user._id, merchantId: merchant._id, role: 'owner' });
    const result = await request(app).post('/api/v1/auth/login').set('Origin', config.FRONTEND_ORIGIN).send({ email: address, password }).expect(204);
    return { merchant, cookie: result.headers['set-cookie'][0].split(';')[0] as string };
}

it('prevents concurrent overselling and safely retries adjustments and reservation finalization', async () => {
    const owner = await seller('inventory-owner@example.test');
    const other = await seller('inventory-other@example.test');
    const prefix = '/api/v1/merchants/' + owner.merchant._id;
    const inventory = prefix + '/inventory';
    const post = (path: string, cookie = owner.cookie) => request(app).post(path).set('Origin', config.FRONTEND_ORIGIN).set('Cookie', cookie);
    const product = await Product.create({
        ...productRecord(productFields.parse({
            name: 'Disposable inventory product', sku: 'TEST-GARMENT', marketplace: 'FASHIONWORLD', category: 'clothing',
            currency: 'INR', priceMinor: 45000,
        })),
        merchantId: owner.merchant._id, status: 'published',
    });
    const warehouse = await post(inventory + '/warehouses').send({
        name: 'Fixture warehouse', code: 'WH-TEST', address: { line: 'Fixture street', city: 'Test City', state: 'Test Region', postalCode: '100000' },
    }).expect(201);
    const variants = prefix + '/products/' + product._id + '/variants';
    await post(variants).send({ code: 'SMALL', currency: 'INR', priceMinor: 45000, ramGb: 8 }).expect(400);
    const variant = await post(variants).send({ code: 'SMALL', currency: 'INR', priceMinor: 45000, size: 'S' }).expect(201);
    expect(variant.body.sku).toBe('TEST-GARMENT:SMALL');
    const position = { variantId: variant.body.id as string, warehouseId: warehouse.body.id as string };
    const receipt = { ...position, key: randomUUID(), action: 'receive', quantity: 5 };
    await post(inventory + '/adjustments', other.cookie).send(receipt).expect(404);
    const competing = await Promise.all([post(inventory + '/adjustments').send(receipt), post(inventory + '/adjustments').send(receipt)]);
    expect(competing.map(result => result.status)).toEqual([204, 204]);
    await post(inventory + '/adjustments').send({ ...receipt, quantity: 3 }).expect(409);
    await post(inventory + '/import').send({ adjustments: [
        { ...receipt, key: randomUUID(), quantity: 1 },
        { ...receipt, key: randomUUID(), action: 'remove', quantity: 999 },
    ] }).expect(409);
    const holds = Array.from({ length: 8 }, (_, index) => ({
        ...position, merchantId: owner.merchant._id, reference: 'fixture-order-' + index, quantity: 2,
        expiresAt: new Date(Date.now() + 300_000),
    }));
    const results = await Promise.allSettled(holds.map(hold => retryUnique(session => reserveStock(hold, session))));
    const accepted = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    expect(accepted).toHaveLength(2);
    const repeated = await retryUnique(session => reserveStock({
        ...position, merchantId: owner.merchant._id, reference: accepted[0].reference, quantity: 2, expiresAt: accepted[0].expiresAt,
    }, session));
    expect(repeated._id.toString()).toBe(accepted[0]._id.toString());
    await Promise.all([1, 2].map(() => mongoose.connection.transaction(session =>
        finalizeReservation(owner.merchant._id, accepted[0].reference, 'committed', session),
    )));
    await Reservation.updateOne({ _id: accepted[1]._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await releaseExpiredReservations()).toBe(1);
    expect(await releaseExpiredReservations()).toBe(0);
    const count = await Balance.findOne({ merchantId: owner.merchant._id, ...position });
    expect(count?.toObject()).toMatchObject({ available: 3, sold: 2, reserved: 0, damaged: 0 });
    const balances = await request(app).get(inventory).set('Cookie', owner.cookie).expect(200);
    expect(balances.body.items[0].alert).toBe('low-stock');
    await request(app).get(inventory + '/adjustments').set('Cookie', other.cookie).expect(404);
    const history = await request(app).get(inventory + '/adjustments').set('Cookie', owner.cookie).expect(200);
    expect(history.body.items).toHaveLength(1);
});
