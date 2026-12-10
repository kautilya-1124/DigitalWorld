import request from 'supertest';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { MerchantEvent } from '../src/models/events.js';
import { Merchant, Membership, User } from '../src/models/identity.js';
import { Balance, Variant, Warehouse } from '../src/models/inventory.js';
import { SellerOrder } from '../src/models/order.js';
import { OrderMessage } from '../src/models/messages.js';
import { OrderReturn } from '../src/models/returns.js';
import { CheckoutPayment, PaymentWebhook, ProviderRefund } from '../src/models/payment.js';
import { Product, productRecord } from '../src/models/product.js';
import { Store } from '../src/models/store.js';
import { Promotion } from '../src/models/promotion.js';
import { PriceObservation } from '../src/models/price-comparison.js';
import { SettlementEntry, SettlementPolicy } from '../src/models/settlement.js';
import { productFields } from '../src/services/catalog.js';
import { hashPassword } from '../src/services/identity.js';
import { postOrderEarnings } from '../src/services/settlement-ledger.js';
import { startLocalMongo } from './support/local-mongo.js';

const token = 'x'.repeat(48);
const secret = 'isolated-razorpay-test-secret';
const account = 'acc_fixture123';
const env = parseEnv({
    NODE_ENV: 'test', ORDERS_ENCRYPTION_KEY: 'b'.repeat(64), STOREFRONT_INTEGRATION_TOKEN: token,
    RAZORPAY_WEBHOOK_SECRET: secret, RAZORPAY_ACCOUNT_ID: account,
});
let app: ReturnType<typeof createApp>;
beforeEach(() => {
    app = createApp(env, () => true, {
        ready: () => true, ordersReady: () => true, shippingReady: () => true, eventsReady: () => true, paymentsReady: () => true,
        settlementsReady: () => true, returnsReady: () => true, messagesReady: () => true, promotionsReady: () => true,
        catalogReady: () => true, inventoryReady: () => true, reviewsReady: () => true,
        adminReady: () => true, storeReady: () => true,
    });
});
const password = 'isolated multi vendor order fixture';
let close: (() => Promise<void>) | undefined;
beforeAll(async () => { close = await startLocalMongo(); });
afterAll(async () => { await close?.(); });

async function merchantUnit(suffix: string) {
    const email = 'order-seller-' + suffix + '@example.test';
    const merchant = await Merchant.create({ name: 'Order fixture ' + suffix, status: 'approved' });
    const user = await User.create({ name: 'Order fixture', email, verifiedAt: new Date(), passwordHash: await hashPassword(password) });
    await Membership.create({ merchantId: merchant._id, userId: user._id, role: 'owner' });
    await Store.create({ merchantId: merchant._id, slug: 'order-fixture-' + suffix, name: merchant.name, status: 'published' });
    const fields = productFields.parse({
        name: 'Isolated fixture product', sku: 'ISOLATED-SKU', marketplace: 'DIGITALWORLD', category: 'electronics',
        priceMinor: 50000, currency: 'INR',
    });
    const product = await Product.create({ ...productRecord(fields), merchantId: merchant._id, status: 'published' });
    const variant = await Variant.create({ merchantId: merchant._id, productId: product._id, sku: 'ISOLATED-SKU:ONLY', priceMinor: 48000, currency: 'INR' });
    const warehouse = await Warehouse.create({
        merchantId: merchant._id, name: 'Isolated fulfillment', code: 'WH-ORDERS',
        address: { line: 'Fixture street', city: 'Test City', state: 'Test Region', postalCode: '100000' },
    });
    await Balance.create({ merchantId: merchant._id, variantId: variant._id, warehouseId: warehouse._id, available: 10 });
    const login = await request(app).post('/api/v1/auth/login').set('Origin', env.FRONTEND_ORIGIN).send({ email, password }).expect(204);
    return { user, merchant, product, variant, warehouse, cookie: login.headers['set-cookie'][0].split(';')[0] as string };
}

it('ingests a multi-merchant checkout once and enforces fulfillment, payment, and isolation', async () => {
    const first = await merchantUnit('first');
    const second = await merchantUnit('second');
    const prefix = '/api/v1/merchants/';
    const intake = '/api/v1/integrations/orders';
    const orderPath = (id: string) => prefix + id + '/orders';
    const data = {
        marketplace: 'DIGITALWORLD', externalOrderId: 'isolated-order-01', paymentMethod: 'cod',
        recipient: { name: 'Recipient fixture', phone: '0000000000', line: 'Test address', city: 'Test City', state: 'Test Region', postalCode: '100000', country: 'IN' },
        lines: [
            { variantId: first.variant._id.toString(), quantity: 2 },
            { variantId: second.variant._id.toString(), quantity: 1 },
        ],
    };
    const submit = (input: object) => request(app).post(intake).set('Authorization', 'Bearer ' + token).send(input);
    await request(app).post(intake).send(data).expect(401);
    await submit({ ...data, marketplace: 'FASHIONWORLD' }).expect(409);
    const [one, two] = await Promise.all([submit(data), submit({ ...data, lines: [...data.lines].reverse() })]);
    expect([one.status, two.status].sort()).toEqual([200, 201]);
    expect(one.body.orderIds).toEqual(two.body.orderIds);
    const auth = 'Bearer ' + token;
    const status = (marketplace: string) => intake + '/status?' + new URLSearchParams({ marketplace, externalOrderId: data.externalOrderId });
    await request(app).get(status('DIGITALWORLD')).expect(401);
    await request(app).get(status('FASHIONWORLD')).set('Authorization', auth).expect(404);
    const snapshot = await request(app).get(status('DIGITALWORLD')).set('Authorization', auth).expect(200);
    expect(snapshot.body.orders.map((order: { id: string }) => order.id).sort()).toEqual([...one.body.orderIds].sort());
    expect(snapshot.text).not.toContain(data.recipient.name);
    const feed = '/api/v1/integrations/catalog?marketplace=';
    const catalog = await request(app).get(feed + 'DIGITALWORLD').set('Authorization', auth).expect(200);
    expect(catalog.body.items.map((item: { id: string }) => item.id)).toEqual([second.product.id, first.product.id]);
    const older = await request(app).get(feed + 'DIGITALWORLD&before=' + second.product.id).set('Authorization', auth).expect(200);
    expect(older.body.items).toMatchObject([{ id: first.product.id, storeSlug: 'order-fixture-first' }]);
    const otherMarket = await request(app).get(feed + 'FASHIONWORLD').set('Authorization', auth).expect(200);
    expect(otherMarket.body).toMatchObject({ items: [], next: null });
    expect(await SellerOrder.countDocuments()).toBe(2);
    expect(await MerchantEvent.countDocuments({ type: 'order.created' })).toBe(2);
    await submit({ ...data, lines: [{ ...data.lines[0], quantity: 3 }, data.lines[1]] }).expect(409);
    const firstOrders = orderPath(first.merchant._id.toString());
    const secondOrders = orderPath(second.merchant._id.toString());
    const read = (route: string, cookie = first.cookie) => request(app).get(route).set('Cookie', cookie);
    const list = await read(firstOrders + '?q=' + data.externalOrderId).expect(200);
    const id = list.body.items[0]._id as string;
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].totalMinor).toBe(96000);
    expect(list.body.items[0]).not.toHaveProperty('recipient');
    const other = await read(secondOrders, second.cookie).expect(200);
    expect(other.body.items[0].totalMinor).toBe(48000);
    await read(firstOrders + '/' + id, second.cookie).expect(404);
    await read(secondOrders + '/' + id, second.cookie).expect(404);
    const details = await read(firstOrders + '/' + id).expect(200);
    expect(details.body.recipient.name).toBe(data.recipient.name);
    expect(details.body.lines[0]).not.toHaveProperty('reservationRef');
    expect((await SellerOrder.findById(id).select('+recipientCipher'))?.recipientCipher).not.toContain(data.recipient.name);
    const actions = (items: object[]) => request(app).post(firstOrders + '/actions').set('Origin', env.FRONTEND_ORIGIN).set('Cookie', first.cookie).send({ items });
    await actions([{ id, revision: 1, action: 'pack' }]).expect(409);
    await actions([{ id, revision: 1, action: 'accept' }]).expect(204);
    await actions([{ id, revision: 2, action: 'pack', invoiceReference: 'FIXTURE-INV-01' }]).expect(204);
    await actions([{ id, revision: 3, action: 'cancel', reason: 'Fixture cancellation' }]).expect(204);
    expect((await Balance.findOne({ merchantId: first.merchant._id }))?.toObject()).toMatchObject({ available: 10, reserved: 0, sold: 0 });
    expect((await Balance.findOne({ merchantId: second.merchant._id }))?.toObject()).toMatchObject({ available: 9, reserved: 1, sold: 0 });
    const csv = await read(firstOrders + '/export').expect(200);
    expect(csv.text).toContain(data.externalOrderId);
    expect(csv.text).not.toContain(data.recipient.name);
    const placed = await submit({ ...data, externalOrderId: 'isolated-order-02', paymentMethod: 'online', lines: [data.lines[0]] }).expect(201);
    await actions([{ id: placed.body.orderIds[0], revision: 1, action: 'accept' }]).expect(409);

    const secondId = other.body.items[0]._id as string;
    const secondPath = secondOrders + '/' + secondId;
    const shipments = secondPath + '/shipments';
    const change = (route: string, payload: object) => request(app).post(route).set('Origin', env.FRONTEND_ORIGIN).set('Cookie', second.cookie).send(payload);
    await change(secondOrders + '/actions', { items: [{ id: secondId, action: 'accept', revision: 1 }] }).expect(204);
    await change(secondOrders + '/actions', { items: [{ id: secondId, action: 'pack', revision: 2 }] }).expect(204);
    await change(shipments, { warehouseId: first.warehouse._id.toString(), courier: 'Fixture courier', trackingNumber: 'TEST-TRK-09', revision: 3 }).expect(409);
    const booked = await change(shipments, {
        warehouseId: second.warehouse._id.toString(), courier: 'Fixture courier', trackingNumber: 'TEST-TRK-09', revision: 3,
    }).expect(201);
    const shipment = shipments + '/' + booked.body.id;
    await read(shipment + '/label', first.cookie).expect(404);
    const label = await read(shipment + '/label', second.cookie).expect(200);
    expect(label.text).toContain('TEST-TRK-09');
    await change(secondOrders + '/actions', { items: [{ id: secondId, action: 'cancel', revision: 4, reason: 'Fixture reason' }] }).expect(409);
    await change(shipment + '/status', { status: 'delivered', revision: 1 }).expect(409);
    await change(shipment + '/status', { status: 'in-transit', revision: 1 }).expect(204);
    expect((await read(secondPath, second.cookie).expect(200)).body.fulfillment).toBe('shipped');
    await change(shipment + '/status', { status: 'failed', revision: 2 }).expect(400);
    await change(shipment + '/status', { status: 'failed', revision: 2, note: 'Fixture delivery attempt' }).expect(204);
    await change(shipment + '/status', { status: 'returning', revision: 3, note: 'Fixture return to origin' }).expect(204);
    await change(shipment + '/status', { status: 'returned', revision: 4 }).expect(204);
    expect((await read(secondPath, second.cookie).expect(200)).body.fulfillment).toBe('return-to-origin');
});

it('verifies signed raw Razorpay requests and reconciles duplicate and out-of-order events', async () => {
    const seller = await merchantUnit('payment');
    const unrelated = await merchantUnit('unrelated');
    const providerOrderId = 'order_fixture123';
    const paymentId = 'pay_fixture123';
    const createdAt = Math.floor(Date.now() / 1000);
    const event = (status: string, amount = 48000) => ({
        account_id: account, event: 'payment.' + status,
        payload: { payment: { entity: { id: paymentId, order_id: providerOrderId, amount, currency: 'INR', status, created_at: createdAt } } },
    });
    function webhook(id: string, payload: object, key = secret) {
        const body = JSON.stringify(payload, null, 2);
        return request(app).post('/api/v1/webhooks/razorpay').type('json')
            .set('x-razorpay-event-id', id)
            .set('x-razorpay-signature', createHmac('sha256', key).update(body).digest('hex'))
            .send(body);
    }
    await webhook('evt_capture', event('captured'), 'wrong fixture secret').expect(401);
    await webhook('evt_foreign', { ...event('captured'), account_id: 'acc_other123' }).expect(403);
    await webhook('evt_capture', event('captured')).expect(409);
    expect((await PaymentWebhook.findOne({ providerEventId: 'evt_capture' }))?.state).toBe('unmatched');
    const order = await request(app).post('/api/v1/integrations/orders').set('Authorization', 'Bearer ' + token).send({
        marketplace: 'DIGITALWORLD', externalOrderId: 'isolated-payment-01', paymentMethod: 'online', providerOrderId,
        recipient: { name: 'Recipient fixture', phone: '0000000000', line: 'Test address', city: 'Test City', state: 'Test Region', postalCode: '100000', country: 'IN' },
        lines: [{ variantId: seller.variant._id.toString(), quantity: 1 }],
    }).expect(201);
    const orderId = order.body.orderIds[0];
    await User.updateOne({ email: 'order-seller-unrelated@example.test' }, { $set: { role: 'admin' } });
    const adminPost = (path: string, body: object, cookie = unrelated.cookie) => request(app).post('/api/v1/admin/settlements' + path)
        .set('Origin', env.FRONTEND_ORIGIN).set('Cookie', cookie).send(body);
    const policy = {
        marketplace: 'DIGITALWORLD', version: 'fixture-v1', marketplaceBps: 1000,
        categoryBps: { electronics: 500 }, merchantBps: { [seller.merchant._id.toString()]: 750 },
    };
    await adminPost('/policies', policy, seller.cookie).expect(403);
    const policyId = (await adminPost('/policies', policy).expect(201)).body.id;
    await adminPost('/policies', policy).expect(409);
    const posting = { policyId, transactionFeeMinor: 820, shippingDeductionMinor: 160, deductionReference: 'fixture-invoice' };
    await adminPost('/orders/' + orderId, posting).expect(409);
    await webhook('evt_mismatch', event('captured', 47999)).expect(409);
    expect((await SellerOrder.findById(orderId))?.payment).toBe('pending');
    await webhook('evt_capture', event('captured')).expect(204);
    await webhook('evt_capture', event('captured')).expect(204);
    await webhook('evt_duplicate', event('captured')).expect(204);
    await webhook('evt_authorized', event('authorized')).expect(204);
    expect((await SellerOrder.findById(orderId))?.toObject()).toMatchObject({ payment: 'paid', revision: 2 });
    const merchantPath = '/api/v1/merchants/' + seller.merchant._id + '/payments';
    await request(app).get(merchantPath).set('Cookie', unrelated.cookie).expect(404);
    const history = await request(app).get(merchantPath).set('Cookie', seller.cookie).expect(200);
    expect(history.body.items[0]).toMatchObject({ reference: paymentId, totalMinor: 48000, providerStatus: 'captured' });
    await request(app).get('/api/v1/admin/payments/reconciliation').set('Cookie', seller.cookie).expect(403);
    const postings = await Promise.all([
        adminPost('/orders/' + orderId, posting), adminPost('/orders/' + orderId, posting),
    ]);
    expect(postings.map(item => item.status).sort(), JSON.stringify(postings.map(item => item.body))).toEqual([200, 201]);
    expect(postings[0].body.id).toBe(postings[1].body.id);
    await adminPost('/orders/' + orderId, { ...posting, transactionFeeMinor: 821 }).expect(409);
    const statement = '/api/v1/merchants/' + seller.merchant._id + '/settlements';
    await request(app).get(statement).set('Cookie', unrelated.cookie).expect(404);
    const earnings = await request(app).get(statement).set('Cookie', seller.cookie).expect(200);
    expect(earnings.body.items).toHaveLength(1);
    expect(earnings.body.items[0]).toMatchObject({
        kind: 'earning', currency: 'INR', grossMinor: 48000, commissionMinor: 3600, netMinor: 43420,
    });
    const returnPath = '/api/v1/merchants/' + seller.merchant._id + '/orders/' + orderId + '/return';
    const post = (path: string, payload: object, cookie = seller.cookie) => request(app).post(path)
        .set('Origin', env.FRONTEND_ORIGIN).set('Cookie', cookie).send(payload);
    const claim = { amountMinor: 10000, reason: 'Fixture return reason' };
    await post(returnPath, claim).expect(409);
    await SellerOrder.updateOne({ _id: orderId }, { $set: { fulfillment: 'delivered' } });
    await post(returnPath, claim, unrelated.cookie).expect(404);
    await post(returnPath, { ...claim, amountMinor: 48001 }).expect(409);
    await post(returnPath, claim).expect(201);
    await post(returnPath, claim).expect(409);
    await post(returnPath + '/review', { decision: 'receive', note: 'Too early' }).expect(409);
    await post(returnPath + '/review', { decision: 'approve', note: 'Approved for local fixture' }).expect(204);
    await post(returnPath + '/review', { decision: 'receive', note: 'Item inspected' }).expect(204);
    const refund = {
        account_id: account, event: 'refund.processed',
        payload: { refund: { entity: { id: 'rfnd_fixture123', payment_id: paymentId, amount: 48000, status: 'processed', created_at: createdAt } } },
    };
    const partial = {
        ...refund, payload: { refund: { entity: { ...refund.payload.refund.entity, id: 'rfnd_partial123', amount: 10000 } } },
    };
    await webhook('evt_partial', partial).expect(204);
    expect((await request(app).get(statement).set('Cookie', seller.cookie).expect(200)).body.items).toHaveLength(1);
    const allocationPath = '/api/v1/admin/refunds/rfnd_partial123/allocate';
    const split = { orders: [{ orderId, amountMinor: 10000 }] };
    await request(app).get(allocationPath).set('Cookie', seller.cookie).expect(403);
    const available = await request(app).get(allocationPath).set('Cookie', unrelated.cookie).expect(200);
    expect(available.body).toMatchObject({ amountMinor: 10000, currency: 'INR', status: 'unallocated', eligible: [{ orderId, remainingMinor: 10000 }] });
    await post(allocationPath, split).expect(403);
    await post(allocationPath, { orders: [{ orderId, amountMinor: 9999 }] }, unrelated.cookie).expect(409);
    const unrelatedId = (await SellerOrder.findOne({ _id: { $ne: orderId } }).orFail())._id.toString();
    await post(allocationPath, { orders: [{ orderId: unrelatedId, amountMinor: 10000 }] }, unrelated.cookie).expect(409);
    const allocated = await Promise.all([post(allocationPath, split, unrelated.cookie), post(allocationPath, split, unrelated.cookie)]);
    expect(allocated.map(response => response.status).sort()).toEqual([200, 201]);
    expect((await request(app).get(allocationPath).set('Cookie', unrelated.cookie).expect(200)).body.status).toBe('allocated');
    const returned = await request(app).get(returnPath).set('Cookie', seller.cookie).expect(200);
    expect(returned.body.item).toMatchObject({ state: 'refunded', allocatedMinor: 10000 });
    const partialLedger = await request(app).get(statement).set('Cookie', seller.cookie).expect(200);
    expect(partialLedger.body.items[0]).toMatchObject({
        kind: 'refund-allocation', grossMinor: -10000, commissionMinor: -750, netMinor: -9250,
    });
    refund.payload.refund.entity.amount = 38000;
    await webhook('evt_refund', refund).expect(204);
    await webhook('evt_refund_dup', refund).expect(204);
    expect(await ProviderRefund.countDocuments()).toBe(2);
    expect((await CheckoutPayment.findOne({ providerOrderId }))?.toObject()).toMatchObject({ status: 'refunded', refundedMinor: 48000 });
    expect((await SellerOrder.findById(orderId))?.payment).toBe('refunded');
    const reversal = await request(app).get(statement).set('Cookie', seller.cookie).expect(200);
    expect(reversal.body.items).toHaveLength(3);
    expect(reversal.body.items[0]).toMatchObject({
        kind: 'full-refund', grossMinor: -38000, commissionMinor: -2850, netMinor: -35150,
    });
    await adminPost('/orders/' + orderId, posting).expect(200);
    const reportPath = '/api/v1/merchants/' + seller.merchant._id + '/reports/performance';
    const from = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const reports = (query: string, cookie = seller.cookie) => request(app).get(reportPath + '?' + query).set('Cookie', cookie);
    const query = new URLSearchParams({ from, to }).toString();
    await reports(query, unrelated.cookie).expect(404);
    const report = await reports(query).expect(200);
    expect(report.headers['cache-control']).toBe('private, no-store');
    expect(report.body.totals).toEqual([{
        currency: 'INR', orders: 1, delivered: 1, captures: 1, orderedMinor: '48000', capturedMinor: '48000',
        earningsGrossMinor: '48000', refundMinor: '48000', commissionMinor: '0', feesMinor: '820',
        shippingMinor: '160', netMinor: '-980',
    }]);
    const csv = await reports(query + '&format=csv').expect(200);
    expect(csv.headers['content-disposition']).toContain('performance-');
    expect(csv.text).toContain('date_utc,currency,orders_placed');
});

it('limits report dates, keeps currencies separate, and preserves large minor-unit totals', async () => {
    const seller = await merchantUnit('reporting');
    const base = {
        merchantId: seller.merchant._id, marketplace: 'DIGITALWORLD', lines: [], history: [],
        paymentMethod: 'online', payment: 'pending', fulfillment: 'awaiting-acceptance',
        reservationExpiresAt: new Date('2026-01-06T00:00:00Z'),
    };
    const orders = await SellerOrder.insertMany([
        { ...base, externalOrderId: 'RPT-1', currency: 'INR', totalMinor: Number.MAX_SAFE_INTEGER, createdAt: new Date('2026-01-05T00:00:00Z') },
        { ...base, externalOrderId: 'RPT-2', currency: 'INR', totalMinor: 2, createdAt: new Date('2026-01-05T23:59:59Z') },
        { ...base, externalOrderId: 'RPT-3', currency: 'USD', totalMinor: 3200, createdAt: new Date('2026-01-05T12:00:00Z') },
        { ...base, externalOrderId: 'RPT-4', currency: 'INR', totalMinor: 43, createdAt: new Date('2026-01-06T00:00:00Z') },
    ]);
    const outside = await Merchant.create({ name: 'Isolated reporting vendor', status: 'approved' });
    const outsideOrder = await SellerOrder.create({
        ...base, merchantId: outside._id, externalOrderId: 'RPT-2', currency: 'INR', totalMinor: 5300,
        createdAt: new Date('2026-01-05T12:00:00Z'),
    });
    await CheckoutPayment.create({
        providerOrderId: 'order_reportfixture', capturedPaymentId: 'pay_reportfixture', currency: 'INR',
        amountMinor: 5302, status: 'captured', capturedAt: new Date('2026-01-05T23:59:59Z'), orderIds: [orders[1]._id, outsideOrder._id],
    });
    const path = '/api/v1/merchants/' + seller.merchant._id + '/reports/performance';
    const report = (from: string, to: string) => request(app).get(path).query({ from, to }).set('Cookie', seller.cookie);
    const result = await report('2026-01-05', '2026-01-05').expect(200);
    expect(result.body.totals).toMatchObject([
        { currency: 'INR', orders: 2, captures: 1, orderedMinor: '9007199254740993', capturedMinor: '2' },
        { currency: 'USD', orders: 1, orderedMinor: '3200' },
    ]);
    expect(result.body.daily).toHaveLength(2);
    expect((await report('2026-01-01', '2026-01-01').expect(200)).body.totals).toEqual([]);
    await report('2026-01-06', '2026-01-05').expect(400);
    await report('2025-01-01', '2026-01-02').expect(400);
    await report('2026-02-30', '2026-03-01').expect(400);
    await Membership.updateOne({ merchantId: seller.merchant._id }, { $set: { role: 'staff' } });
    await report('2026-01-05', '2026-01-05').expect(403);
});

it('isolates order messages, preserves unread updates, and deduplicates retries', async () => {
    const seller = await merchantUnit('messages');
    const other = await merchantUnit('messages-other');
    const order = await SellerOrder.create({
        merchantId: seller.merchant._id, marketplace: 'DIGITALWORLD', externalOrderId: 'MSG-ORDER-1',
        currency: 'INR', totalMinor: 48000, lines: [], history: [], paymentMethod: 'online',
        payment: 'pending', fulfillment: 'awaiting-acceptance', reservationExpiresAt: new Date(),
    });
    const inbox = '/api/v1/merchants/' + seller.merchant._id + '/messages';
    const path = inbox + '/' + order._id;
    const buyerPath = '/api/v1/integrations/order-messages/' + order._id;
    const checkout = { marketplace: order.marketplace, externalOrderId: order.externalOrderId };
    const auth = 'Bearer ' + token;
    const customerPost = (payload: object) => request(app).post(buyerPath).set('Authorization', auth).query(checkout).send(payload);
    const sellerGet = (url: string, cookie = seller.cookie) => request(app).get(url).set('Cookie', cookie);
    const sellerPost = (url: string, payload: object) => request(app).post(url).set('Cookie', seller.cookie)
        .set('Origin', env.FRONTEND_ORIGIN).send(payload);
    await request(app).get(buyerPath).query(checkout).expect(401);
    await request(app).get(buyerPath).set('Authorization', auth).query({ ...checkout, externalOrderId: 'DIFFERENT' }).expect(404);
    await sellerGet(path, other.cookie).expect(404);
    expect((await sellerGet(path).expect(200)).body.items).toEqual([]);
    const first = { clientId: randomUUID(), body: 'Fixture delivery question' };
    const sent = await Promise.all([customerPost(first), customerPost(first)]);
    expect(sent.map(response => response.status).sort()).toEqual([200, 201]);
    expect(sent[0].body.id).toBe(sent[1].body.id);
    expect(await MerchantEvent.countDocuments({ type: 'message.received', subjectId: order._id })).toBe(1);
    const stored = await OrderMessage.findById(sent[0].body.id).select('ciphertext').orFail();
    expect(stored.ciphertext).not.toContain(first.body);
    await customerPost({ ...first, body: 'Different fixture text' }).expect(409);
    expect((await sellerGet(inbox).expect(200)).body.items[0]).toMatchObject({ orderId: order._id.toString(), unread: true });

    const second = { clientId: randomUUID(), body: 'Fixture follow-up' };
    await customerPost(second).expect(201);
    await sellerPost(path + '/read', { through: 1 }).expect(204);
    expect((await sellerGet(path).expect(200)).body.unread).toBe(true);
    await sellerPost(path + '/read', { through: 2 }).expect(204);
    expect((await sellerGet(inbox).expect(200)).body.items[0].unread).toBe(false);
    const reply = { clientId: randomUUID(), body: 'Fixture seller reply' };
    await request(app).post(path).set('Cookie', seller.cookie).send(reply).expect(403);
    await sellerPost(path, reply).expect(201);
    await sellerPost(path, reply).expect(200);
    const history = await request(app).get(buyerPath).set('Authorization', auth).query(checkout).expect(200);
    expect(history.body.items.map((item: { body: string }) => item.body)).toEqual([first.body, second.body, reply.body]);
    expect(history.body.items.map((item: { sequence: number }) => item.sequence)).toEqual([1, 2, 3]);
    expect(history.body.items[2]).not.toHaveProperty('actorId');
    expect((await sellerGet(path + '?before=3').expect(200)).body.items).toHaveLength(2);
});

it('quotes scoped campaigns, preserves the charged amount and redeems a capped coupon once', async () => {
    const seller = await merchantUnit('promotion');
    const other = await merchantUnit('promotion-other');
    const path = '/api/v1/merchants/' + seller.merchant.id + '/promotions';
    const route = '/api/v1/integrations/orders';
    const now = Date.now();
    const campaign = { name: 'Fixture campaign', marketplace: 'DIGITALWORLD', currency: 'INR', kind: 'percentage', value: 1250,
        startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 3_600_000).toISOString() };
    const create = (data: object, cookie = seller.cookie) => request(app).post(path).set('Origin', env.FRONTEND_ORIGIN).set('Cookie', cookie).send(data);
    const activate = (id: string, enabled = true) => request(app).patch(path + '/' + id).set('Origin', env.FRONTEND_ORIGIN).set('Cookie', seller.cookie).send({ enabled });
    const list = (cookie = seller.cookie) => request(app).get(path).set('Cookie', cookie);
    const orderRequest = (suffix: string, input: object) => request(app).post(route + suffix).set('Authorization', 'Bearer ' + token).send(input);
    const cart = { marketplace: 'DIGITALWORLD', paymentMethod: 'online', lines: [
        { variantId: seller.variant.id, quantity: 2 }, { variantId: other.variant.id, quantity: 1 },
    ] };
    const recipient = { name: 'Fixture recipient', phone: '0000000000', line: 'Test address', city: 'Test City', state: 'Test Region', postalCode: '100000', country: 'IN' };
    await list(other.cookie).expect(404);
    await create(campaign, other.cookie).expect(404);
    await create({ ...campaign, productId: other.product.id }).expect(404);
    await create({ ...campaign, value: 10_001 }).expect(400);
    const automatic = (await create({ ...campaign, category: 'electronics' }).expect(201)).body.id as string;
    const bigger = (await create({ ...campaign, kind: 'fixed', value: 13_001, productId: seller.product.id }).expect(201)).body.id as string;
    const future = (await create({ ...campaign, value: 9000, startsAt: new Date(now + 60_000).toISOString() }).expect(201)).body.id as string;
    const couponData = { ...campaign, code: 'fixture-25', value: 250, redemptionLimit: 1, minimumMinor: 96_000 };
    const limited = (await create(couponData).expect(201)).body.id as string;
    await create({ ...couponData, code: 'FIXTURE-25' }).expect(409);
    for (const id of [automatic, bigger, future, limited]) await activate(id).expect(204);
    await request(app).post(route + '/quote').send(cart).expect(401);
    const automaticQuote = await orderRequest('/quote', cart).expect(200);
    expect(automaticQuote.body.groups).toEqual(expect.arrayContaining([
        expect.objectContaining({ merchantId: seller.merchant.id, discountMinor: 13_001, totalMinor: 82_999, promotionId: bigger }),
        expect.objectContaining({ merchantId: other.merchant.id, discountMinor: 0, totalMinor: 48_000 }),
    ]));
    await activate(bigger, false).expect(204);
    const stale = await orderRequest('', { ...cart, externalOrderId: 'promotion-stale', recipient, quoteId: automaticQuote.body.quoteId }).expect(409);
    expect(stale.body.code).toBe('CHECKOUT_PRICE_CHANGED');
    expect(await SellerOrder.countDocuments({ externalOrderId: 'promotion-stale' })).toBe(0);

    const coupon = { merchantId: seller.merchant.id, code: 'fixture-25' };
    await orderRequest('/quote', { ...cart, coupon, lines: [{ ...cart.lines[0], quantity: 1 }, cart.lines[1]] }).expect(409);
    await orderRequest('/quote', { ...cart, coupon: { ...coupon, merchantId: other.merchant.id } }).expect(409);
    const quote = await orderRequest('/quote', { ...cart, coupon }).expect(200);
    expect(quote.body.groups).toContainEqual(expect.objectContaining({ merchantId: seller.merchant.id, discountMinor: 2400, totalMinor: 93_600, promotionId: limited }));
    expect((await Promotion.findById(limited))?.uses).toBe(0);

    const attempt = (suffix: string) => ({ ...cart, coupon, recipient, quoteId: quote.body.quoteId, externalOrderId: 'promotion-checkout-' + suffix, providerOrderId: 'order_promoFixture' + suffix });
    const [one, two] = await Promise.all([orderRequest('', attempt('one')), orderRequest('', attempt('two'))]);
    expect([one.status, two.status].sort()).toEqual([201, 409]);
    const winning = one.status === 201 ? attempt('one') : attempt('two');
    expect((one.status === 409 ? one : two).body.code).toBe('COUPON_UNAVAILABLE');
    await orderRequest('', { ...winning, coupon: { ...coupon, code: 'FIXTURE-25' }, lines: [...cart.lines].reverse() }).expect(200);
    expect((await CheckoutPayment.findOne({ providerOrderId: winning.providerOrderId }))?.amountMinor).toBe(141_600);
    const order = await SellerOrder.findOne({ merchantId: seller.merchant._id, externalOrderId: winning.externalOrderId }).orFail();
    expect(order.toObject()).toMatchObject({ subtotalMinor: 96_000, totalMinor: 93_600, discountMinor: 2400, lines: [{ discountMinor: 2400 }] });
    const captured = JSON.stringify({ account_id: account, event: 'payment.captured', payload: { payment: { entity: {
        id: 'pay_promoFixture', order_id: winning.providerOrderId, amount: 141_600, currency: 'INR', status: 'captured', created_at: Math.floor(now / 1000),
    } } } });
    await request(app).post('/api/v1/webhooks/razorpay').type('json').set('x-razorpay-event-id', 'evt_promo_capture')
        .set('x-razorpay-signature', createHmac('sha256', secret).update(captured).digest('hex')).send(captured).expect(204);
    const policy = await SettlementPolicy.create({ marketplace: 'DIGITALWORLD', version: 'promo-test-v1', marketplaceBps: 500,
        categoryBps: {}, merchantBps: {}, createdBy: seller.user._id });
    const entry = await postOrderEarnings(order.id, { policyId: policy.id, transactionFeeMinor: 0, shippingDeductionMinor: 0 }, seller.user._id);
    expect((await SettlementEntry.findById(entry.id).orFail()).toObject()).toMatchObject({ grossMinor: 93_600, commissionMinor: 4680 });
    const ask = (question: string) => request(app).post('/api/v1/merchants/' + seller.merchant.id + '/assistant/ask')
        .set('Origin', env.FRONTEND_ORIGIN).set('Cookie', seller.cookie).send({ question });
    expect((await ask('How much was captured?').expect(200)).body.rows).toEqual([{ currency: 'INR', captures: 1, valueMinor: '93600' }]);
    expect((await ask('What are my posted earnings?').expect(200)).body.rows).toEqual([{ currency: 'INR', grossMinor: '93600', valueMinor: '88920' }]);
    const campaigns = (await list().expect(200)).body.items;
    expect(campaigns).toContainEqual(expect.objectContaining({ _id: limited, uses: 1, status: 'exhausted', discountedMinor: '2400' }));
    expect(campaigns).toContainEqual(expect.objectContaining({ _id: future, uses: 0, status: 'scheduled' }));
});

it('answers from authorized merchant records and gates external listing drafts', async () => {
    const owner = await merchantUnit('assistant');
    const other = await merchantUnit('assistant-other');
    const path = '/api/v1/merchants/' + owner.merchant.id + '/assistant';
    const post = (route: string, body: object, cookie = owner.cookie, api = app) =>
        request(api).post(path + route).set('Origin', env.FRONTEND_ORIGIN).set('Cookie', cookie).send(body);
    await Balance.updateMany({ merchantId: { $in: [owner.merchant._id, other.merchant._id] } }, { available: 2 });
    const order = { marketplace: 'DIGITALWORLD', currency: 'INR', externalOrderId: 'ASSISTANT-FIXTURE', lines: [],
        history: [], payment: 'due-on-delivery', paymentMethod: 'cod', reservationExpiresAt: new Date() };
    await SellerOrder.create([
        { ...order, merchantId: owner.merchant._id, totalMinor: 9700 },
        { ...order, merchantId: other.merchant._id, totalMinor: 98500 },
    ]);
    await request(app).get(path).expect(401);
    await request(app).get(path).set('Cookie', other.cookie).expect(404);
    const caps = await request(app).get(path).set('Cookie', owner.cookie).expect(200);
    expect(caps.body).toEqual({ listingDrafts: false, providerConfigured: false, imageImprovement: 'provider-required', reviewSummaries: 'review-source-required' });
    await request(app).post(path + '/ask').set('Cookie', owner.cookie).send({ question: 'Sales' }).expect(403);
    await post('/ask', { question: 'Sales' }, other.cookie).expect(404);
    await post('/ask', { question: 'A different question', merchantId: other.merchant.id }).expect(400);
    await post('/ask', { question: 'A different question' }).expect(422);
    const stock = await post('/ask', { question: 'Which items are low on stock?' }).expect(200);
    expect(stock.body).toEqual({ kind: 'stock', more: false, rows: [{ sku: owner.variant.sku, warehouse: owner.warehouse.code, available: 2, lowThreshold: 5 }] });
    const sales = await post('/ask', { question: 'How many orders did I receive in the last 7 days?' }).expect(200);
    expect(sales.body).toMatchObject({ kind: 'orders', rows: [{ currency: 'INR', orders: 1, valueMinor: '9700' }] });
    expect((Date.parse(sales.body.to) - Date.parse(sales.body.from)) / 86_400_000).toBe(6);
    expect((await post('/ask', { question: 'How do I create a coupon?' }).expect(200)).body.path).toBe('/dashboard/marketing');
    expect((await post('/listing-draft', { sku: owner.product.sku }).expect(503)).body.code).toBe('ASSISTANT_CONFIGURATION_REQUIRED');

    const inputs: unknown[] = [];
    const configured = createApp(env, () => true, { ready: () => true, catalogReady: () => true,
        assistantProvider: { draftListing: async (facts, categories) => {
            inputs.push(facts);
            return { title: facts.name, description: 'Isolated listing draft', seoTitle: facts.name, seoDescription: 'Isolated listing draft',
                category: inputs.length === 1 ? 'footwear' : categories[0] };
        } },
    });
    await post('/listing-draft', { sku: owner.product.sku }, other.cookie, configured).expect(404);
    await post('/listing-draft', { sku: 'NOT-IN-WORKSPACE' }, owner.cookie, configured).expect(404);
    await post('/listing-draft', { sku: owner.product.sku }, owner.cookie, configured).expect(502);
    const draft = await post('/listing-draft', { sku: owner.product.sku }, owner.cookie, configured).expect(200);
    expect(draft.body.category).toBe('smartphones');
    expect(inputs).toEqual(Array(2).fill({ name: 'Isolated fixture product', brand: '', marketplace: 'DIGITALWORLD', category: 'electronics' }));
    await Membership.updateOne({ userId: owner.user._id, merchantId: owner.merchant._id }, { role: 'staff' });
    await post('/ask', { question: 'Sales' }).expect(403);
});

it('compares verified variant offers with merchant isolation, history and quota', async () => {
    const seller = await merchantUnit('pricing');
    const other = await merchantUnit('pricing-other');
    const path = '/api/v1/merchants/' + seller.merchant.id + '/price-comparison';
    const input = { sku: seller.variant.sku, condition: 'new' };
    const gtin = '012345678905';
    await Product.updateOne({ _id: seller.product._id }, { $set: { brand: 'Test Manufacturer', 'details.specs': [
        { name: 'Model', value: 'Fixture-100' }, { name: 'Condition', value: 'New' },
    ] } });
    await Variant.updateOne({ _id: seller.variant._id }, { $set: { barcode: gtin, color: 'Black', storageGb: 128 } });

    const get = (route: string, api = app, cookie = seller.cookie) => request(api).get(path + route).set('Cookie', cookie);
    const search = (api = app, payload = input, cookie = seller.cookie) => request(api).post(path + '/search')
        .set('Origin', env.FRONTEND_ORIGIN).set('Cookie', cookie).send(payload);
    await get('', app, other.cookie).expect(404);
    expect((await get('').expect(200)).body.status).toBe('configuration-required');
    expect((await get('/variant').query(input).expect(200)).body).toMatchObject({ identityReady: true, comparison: null, merchantPriceMinor: 48000 });
    expect((await search().expect(503)).body.code).toBe('PRICE_PROVIDER_REQUIRED');

    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let entered!: () => void;
    const firstLookup = new Promise<void>(resolve => { entered = resolve; });
    const requested: unknown[] = [];
    const configured = createApp(env, () => true, { ready: () => true, eventsReady: () => true, inventoryReady: () => true,
        pricingReady: () => true, pricingProvider: {
            policy: { source: 'Isolated offer fixture', account: 'pricing-fixture', monthlyLimit: 2, cacheSeconds: 60, retentionSeconds: 600 },
            search: async target => {
                requested.push(target);
                if (requested.length === 1) { entered(); await gate; }
                const offer = { gtin, brand: 'test manufacturer', model: 'FIXTURE-100', attributes: { color: 'black', storageGb: 128 },
                    currency: 'INR', condition: 'new', retailer: 'Fixture retailer', sourceOfferId: 'item-1',
                    url: 'https://retailer.example.test/variant?sku=123&utm_source=fixture', priceMinor: requested.length === 1 ? 44000 : 45000 };
                return { observedAt: new Date().toISOString(), offers: [offer,
                    { ...offer, url: 'https://retailer.example.test/variant?sku=123' },
                    { ...offer, sourceOfferId: 'conflict', url: 'https://retailer.example.test/conflict', priceMinor: 200 },
                    { ...offer, sourceOfferId: 'conflict', url: 'https://retailer.example.test/conflict', priceMinor: 300 },
                    { ...offer, brand: 'Another brand', priceMinor: 500 }, { ...offer, model: 'Fixture-100 Pro', priceMinor: 600 },
                    { ...offer, currency: 'USD', priceMinor: 700 }, { ...offer, condition: 'refurbished', priceMinor: 800 },
                    { ...offer, attributes: { color: 'black', storageGb: 256 }, priceMinor: 900 },
                    { ...offer, gtin: '012345678906', priceMinor: 1000 }, { ...offer, url: 'http://retailer.example.test/variant', priceMinor: 1100 },
                ] };
            },
        },
    });
    await search(configured, input, other.cookie).expect(404);
    await request(configured).post(path + '/search').set('Cookie', seller.cookie).send(input).expect(403);
    const pending = search(configured).then(response => response);
    try {
        await Promise.race([firstLookup, pending.then(response => { throw new Error('Search completed before provider entry: ' + response.status); })]);
        expect((await search(configured).expect(409)).body.code).toBe('PRICE_SEARCH_BUSY');
    } finally { release(); }
    const first = await pending;
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ source: 'Isolated offer fixture', priceReference: { lowestMinor: 44000, differenceMinor: 4000 } });
    expect(first.body.comparison.offers).toEqual([{ retailer: 'Fixture retailer', url: 'https://retailer.example.test/variant?sku=123', priceMinor: 44000 }]);
    expect((await search(configured).expect(200)).body.comparison.observedAt).toBe(first.body.comparison.observedAt);
    expect(requested).toEqual([{ gtin: '00012345678905', brand: 'Test Manufacturer', model: 'fixture-100',
        attributes: { color: 'Black', storageGb: 128 }, currency: 'INR', condition: 'new' }]);
    await PriceObservation.updateOne({ merchantId: seller.merchant._id }, { cacheUntil: new Date(0) });
    expect((await get('/variant', configured).query(input).expect(200)).body.comparison.offers).toEqual([]);
    const second = await search(configured).expect(200);
    expect(second.body.comparison.history.map((point: { lowestMinor: number }) => point.lowestMinor)).toEqual([45000, 44000]);
    expect(await MerchantEvent.countDocuments({ merchantId: seller.merchant._id, type: 'competitor.price.updated' })).toBe(1);
    expect(await MerchantEvent.countDocuments({ merchantId: other.merchant._id, type: 'competitor.price.updated' })).toBe(0);
    const refurbished = { ...input, condition: 'refurbished' };
    expect((await get('/variant', configured).query(refurbished).expect(200)).body.comparison.history).toEqual([]);
    expect((await search(configured, refurbished).expect(429)).body.code).toBe('PRICE_SEARCH_QUOTA');
    expect(requested).toHaveLength(2);
});

it('enforces administrator access and records revision-checked platform operations', async () => {
    const operator = await merchantUnit('admin-operator');
    const seller = await merchantUnit('admin-target');
    await User.updateOne({ _id: operator.user._id }, { role: 'admin' });
    await Membership.create({ userId: seller.user._id, merchantId: operator.merchant._id, role: 'staff' });
    const base = '/api/v1/admin/platform';
    const merchantId = seller.merchant.id;
    const statusPath = base + '/merchants/' + merchantId + '/status';
    const get = (path: string, cookie = operator.cookie) => request(app).get(path).set('Cookie', cookie);
    const send = (path: string, data: object, cookie = operator.cookie) => request(app).post(path)
        .set('Origin', env.FRONTEND_ORIGIN).set('Cookie', cookie).send(data);
    const set = (data: object) => request(app).put(base + '/settings').set('Origin', env.FRONTEND_ORIGIN).set('Cookie', operator.cookie).send(data);
    const orders = '/api/v1/merchants/' + merchantId + '/orders';
    const storefront = '/api/v1/public/stores/order-fixture-admin-target';
    await request(app).get(base + '/health').expect(401);
    await get(base + '/merchants', seller.cookie).expect(403);
    await send(statusPath, { action: 'suspend', revision: 0 }, seller.cookie).expect(403);
    await request(app).post(statusPath).set('Cookie', operator.cookie).send({ action: 'suspend', revision: 0 }).expect(403);
    await get(orders, seller.cookie).expect(200);
    await get(storefront).expect(200);
    await Merchant.updateOne({ _id: seller.merchant._id }, { $unset: { adminRevision: 1 } });
    const suspended = await Promise.all([send(statusPath, { action: 'suspend', revision: 0 }), send(statusPath, { action: 'suspend', revision: 0 })]);
    expect(suspended.map(result => result.status).sort()).toEqual([200, 409]);
    await get(orders, seller.cookie).expect(404);
    await get(storefront).expect(404);
    await get('/api/v1/merchants/' + operator.merchant.id + '/orders', seller.cookie).expect(200);
    await send(statusPath, { action: 'reactivate', revision: 0 }).expect(409);
    await send(statusPath, { action: 'reactivate', revision: 1 }).expect(200);
    await get(orders, seller.cookie).expect(200);
    await get(storefront).expect(200);

    const registration = { kind: 'registration' };
    await set({ ...registration, enabled: false, revision: 0 }).expect(204);
    const register = () => send('/api/v1/auth/register', {});
    expect((await register().expect(503)).body.code).toBe('REGISTRATION_PAUSED');
    await set({ ...registration, enabled: true, revision: 0 }).expect(409);
    await set({ ...registration, enabled: true, revision: 1 }).expect(204);
    expect((await register().expect(503)).body.code).toBe('EMAIL_UNAVAILABLE');
    const category = { kind: 'category', marketplace: 'DIGITALWORLD', category: 'electronics' };
    await Product.updateOne({ _id: seller.product._id }, { status: 'approved' });
    const publish = () => send('/api/v1/merchants/' + merchantId + '/products/' + seller.product.id + '/transition', { action: 'publish', revision: 1 }, seller.cookie);
    await set({ ...category, enabled: false, revision: 0 }).expect(204);
    expect((await publish().expect(409)).body.code).toBe('CATEGORY_PAUSED');
    await set({ ...category, enabled: true, revision: 1 }).expect(204);
    await publish().expect(204);

    const order = await SellerOrder.create({ merchantId, externalOrderId: 'ADMIN-FIXTURE', marketplace: 'DIGITALWORLD', currency: 'INR',
        totalMinor: 1000, lines: [], history: [], paymentMethod: 'online', payment: 'paid', reservationExpiresAt: new Date() });
    const record = await OrderReturn.create({ orderId: order._id, merchantId, currency: 'INR', requestedMinor: 200,
        reason: 'Isolated return record', requestedBy: seller.user._id });
    const returnRow = (await get(base + '/returns').expect(200)).body.items.find((row: { _id: string }) => row._id === record.id);
    expect(returnRow).toMatchObject({ orderId: order.id, state: 'requested' });
    expect(returnRow).not.toHaveProperty('reason');
    const dispute = { orderId: order.id, kind: 'return' };
    const created = await send(base + '/disputes', dispute).expect(201);
    await send(base + '/disputes', dispute).expect(409);
    const decision = base + '/disputes/' + created.body.id + '/decision';
    await send(decision, { revision: 1, action: 'resolve', outcome: 'customer-favor' }).expect(409);
    await send(decision, { revision: 1, action: 'review' }).expect(204);
    await send(decision, { revision: 2, action: 'resolve', outcome: 'customer-favor' }).expect(204);
    expect((await get(base + '/disputes?state=resolved').expect(200)).body.items[0]).toMatchObject({ _id: created.body.id, outcome: 'customer-favor' });
    expect((await OrderReturn.findById(record._id))?.state).toBe('requested');

    const policy = { marketplace: 'DIGITALWORLD', version: 'admin-fixture', marketplaceBps: 600, categoryBps: { electronics: 500 }, merchantBps: {} };
    const policies = '/api/v1/admin/settlements/policies';
    await send(policies, policy).expect(201);
    expect((await get(policies).expect(200)).body.items).toContainEqual(expect.objectContaining({ version: policy.version, categoryBps: policy.categoryBps }));
    expect((await get(base + '/analytics').expect(200)).body.orders).toBe(await SellerOrder.countDocuments());
    expect((await get(base + '/health').expect(200)).body.services).toContainEqual({ name: 'Administration', ready: true });
    const events = (await get(base + '/audit').expect(200)).body.items;
    expect(events).toContainEqual(expect.objectContaining({ event: 'merchant_suspended', subject: merchantId, userId: operator.user.id }));
    expect(events).toContainEqual(expect.objectContaining({ event: 'merchant_reactivated', subject: merchantId }));
    expect(events).toContainEqual(expect.objectContaining({ event: 'dispute_resolved', subject: created.body.id }));
    expect(events).toContainEqual(expect.objectContaining({ event: 'commission_policy_created' }));
    const denied = await send('/api/v1/auth/login', { email: 'order-seller-admin-target@example.test', password: 'incorrect fixture phrase' }).expect(401);
    const security = (await get(base + '/security').expect(200)).body;
    expect(security.deniedLogins).toBeGreaterThan(0);
    const denial = security.recent.find((row: { requestId: string }) => row.requestId === denied.headers['x-request-id']);
    expect(denial).toBeDefined();
    expect(denial).not.toHaveProperty('userId');
});
