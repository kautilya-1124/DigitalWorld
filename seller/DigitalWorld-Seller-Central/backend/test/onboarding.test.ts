import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { Merchant, User } from '../src/models/identity.js';
import { Onboarding } from '../src/models/onboarding.js';
import { hashPassword } from '../src/services/identity.js';
import { startLocalMongo } from './support/local-mongo.js';

const env = parseEnv({
    NODE_ENV: 'test',
    KYC_ENCRYPTION_KEY: 'a'.repeat(64),
    KYC_TERMS_URL: 'https://example.test/seller-terms',
    KYC_TERMS_VERSION: 'isolated-test',
});
const password = 'isolated seller onboarding test';
const tokens = new Map<string, string>();
let app: ReturnType<typeof createApp>;
const api = '/api/v1';
const origin = env.FRONTEND_ORIGIN;
const document = Buffer.from('%PDF-1.4\n% disposable synthetic document\n%%EOF\n').toString('base64');

async function signIn(email: string) {
    const result = await request(app).post(api + '/auth/login').set('Origin', origin).send({ email, password }).expect(204);
    return result.headers['set-cookie'][0].split(';')[0] as string;
}

async function createSeller(email: string) {
    const register = request(app).post(api + '/auth/register').set('Origin', origin);
    await register.send({ name: 'Fixture Seller', merchantName: 'Isolated fixture', email, password }).expect(202);
    await request(app).post(api + '/auth/verify').set('Origin', origin).send({ token: tokens.get(email) }).expect(204);
    const cookie = await signIn(email);
    const { body } = await request(app).get(api + '/auth/session').set('Cookie', cookie).expect(200);
    return { cookie, merchantId: body.merchants[0].id as string };
}

describe('merchant onboarding', () => {
    let close: (() => Promise<void>) | undefined;
    beforeAll(async () => { close = await startLocalMongo(); });
    beforeEach(() => {
        tokens.clear();
        app = createApp(env, () => true, {
            ready: () => true, onboardingReady: () => true, storeReady: () => true, catalogReady: () => true,
            mail: async (email, _purpose, token) => { tokens.set(email, token); },
        });
    });
    afterAll(async () => { await close?.(); });

    it('isolates encrypted applications and documents and supports rejection, resubmission, and approval', async () => {
        const seller = await createSeller('applicant@example.test');
        const unrelated = await createSeller('other-applicant@example.test');
        const reviewerAddress = 'reviewer@example.test';
        await User.create({ name: 'Fixture Reviewer', email: reviewerAddress, role: 'admin', verifiedAt: new Date(), passwordHash: await hashPassword(password) });
        const admin = await signIn(reviewerAddress);
        const sellerPath = api + '/merchants/' + seller.merchantId + '/onboarding';
        const queue = api + '/admin/onboarding';
        const review = queue + '/' + seller.merchantId;
        const get = (path: string, cookie: string) => request(app).get(path).set('Cookie', cookie);
        const post = (path: string, cookie = seller.cookie) => request(app).post(path).set('Cookie', cookie).set('Origin', origin);
        const draft = (value: object, revision: number, cookie = seller.cookie) => request(app).put(sellerPath).set('Cookie', cookie).set('Origin', origin)
            .send({ revision, draft: value });
        await get(sellerPath, unrelated.cookie).expect(404);
        await get(queue, unrelated.cookie).expect(403);
        const empty = await get(sellerPath, seller.cookie).expect(200);
        expect(empty.body.revision).toBe(0);
        const address = { line: 'Fixture street', city: 'Test City', state: 'Test Region', postalCode: '100000' };
        const fields = {
            merchantType: 'individual', contactName: 'Test Merchant', contactPhone: '0000000000', legalName: 'Test Merchant',
            pan: 'ZZZZZ0000Z', gstin: null, gstApplies: false, businessAddress: address, pickupAddress: address, warehouseAddress: null,
            bankAccount: '000000000000', ifsc: 'TEST0000000', storeName: 'Fixture Store',
        };
        await draft(fields, 0, unrelated.cookie).expect(404);
        await draft(fields, 0).expect(200, { revision: 1 });
        await draft(fields, 0).expect(409);
        const stored = await Onboarding.findOne({ merchantId: seller.merchantId }).select('+encryptedDraft').lean();
        expect(stored?.encryptedDraft).not.toContain(fields.pan);
        await get(review, admin).expect(404);
        await post(sellerPath + '/submit').send({ revision: 1, termsVersion: env.KYC_TERMS_VERSION }).expect(400);
        await post(sellerPath + '/documents').send({ revision: 1, kind: 'tax', mime: 'application/pdf', contents: 'dGVzdA==' }).expect(400);
        await post(sellerPath + '/documents').send({ revision: 1, kind: 'tax', mime: 'application/pdf', contents: document }).expect(200);
        await post(sellerPath + '/documents').send({ revision: 2, kind: 'bank', mime: 'application/pdf', contents: document }).expect(200);
        await post(sellerPath + '/submit').send({ revision: 3, termsVersion: env.KYC_TERMS_VERSION }).expect(204);
        await draft(fields, 4).expect(409);
        expect((await get(queue, admin).expect(200)).body.items).toHaveLength(1);
        expect((await get(review, admin).expect(200)).body.draft.pan).toBe(fields.pan);
        await get(review + '/documents/tax', unrelated.cookie).expect(403);
        const downloaded = await get(review + '/documents/tax', admin).expect(200);
        expect(downloaded.headers['content-disposition']).toContain('attachment');
        expect(Buffer.from(downloaded.body).toString('base64')).toBe(document);
        await post(review + '/decision', unrelated.cookie).send({ revision: 4, status: 'approved' }).expect(403);
        await post(review + '/decision', admin).send({ revision: 4, status: 'rejected', reason: 'Please review your store details.' }).expect(204);
        await get(review + '/documents/tax', admin).expect(404);
        await draft({ ...fields, storeName: 'Corrected Store' }, 5).expect(200, { revision: 6 });
        await post(sellerPath + '/submit').send({ revision: 6, termsVersion: env.KYC_TERMS_VERSION }).expect(204);
        await post(review + '/decision', admin).send({ revision: 7, status: 'approved' }).expect(204);
        const final = await get(sellerPath, seller.cookie).expect(200);
        expect(final.body.status).toBe('approved');
        expect(final.body.history.map((entry: { status: string }) => entry.status)).toEqual(['submitted', 'rejected', 'submitted', 'approved']);
        expect((await get(api + '/merchants/' + seller.merchantId, seller.cookie).expect(200)).body.status).toBe('approved');
    });

    it('requires approval to publish a store and scopes staff roles to its merchant', async () => {
        const owner = await createSeller('store-owner@example.test');
        const staff = await createSeller('store-staff@example.test');
        const path = api + '/merchants/' + owner.merchantId;
        const storefront = api + '/public/stores/disposable-shop';
        const get = (url: string, cookie?: string) => request(app).get(url).set('Cookie', cookie ?? '');
        const change = (method: 'put' | 'patch' | 'post' | 'delete', url: string, cookie: string) =>
            request(app)[method](url).set('Cookie', cookie).set('Origin', origin);
        const fields = {
            name: 'Disposable Shop', slug: 'disposable-shop', description: 'A test fixture store.',
            publicEmail: '', shippingPolicy: 'Fixture shipping.', returnPolicy: 'Fixture returns.',
            accent: '#6840c7', status: 'draft', revision: 0,
        };
        await change('put', path + '/store', owner.cookie).send(fields).expect(403);
        await Merchant.updateMany({ _id: { $in: [owner.merchantId, staff.merchantId] } }, { $set: { status: 'approved' } });
        await change('put', path + '/store', owner.cookie).send(fields).expect(200);
        await change('put', api + '/merchants/' + staff.merchantId + '/store', staff.cookie).send(fields).expect(409);
        await change('put', path + '/store', owner.cookie).send({ ...fields, revision: 1, status: 'published' }).expect(200);
        const external = await get(storefront).expect(200);
        expect(external.body.name).toBe(fields.name);
        expect(external.body).not.toHaveProperty('merchantId');
        const logo = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAJoBfm0AAAAASUVORK5CYII=';
        await change('put', path + '/store/assets/logo', staff.cookie).send({ revision: 2, contents: logo, mime: 'image/png' }).expect(404);
        await change('put', path + '/store/assets/logo', owner.cookie).send({ revision: 2, contents: logo, mime: 'image/png' }).expect(200);
        const asset = await get(storefront + '/assets/logo').expect(200);
        expect(asset.headers['content-type']).toBe('image/png');
        expect(Buffer.from(asset.body).toString('base64')).toBe(logo);
        await get(path + '/store', staff.cookie).expect(404);
        await change('post', path + '/staff/invitations', owner.cookie)
            .send({ email: 'store-staff@example.test', role: 'staff' }).expect(202);
        const token = tokens.get('store-staff@example.test');
        await change('post', api + '/staff/accept', owner.cookie).send({ token }).expect(400);
        await change('post', api + '/staff/accept', staff.cookie).send({ token }).expect(204);
        await change('post', api + '/staff/accept', staff.cookie).send({ token }).expect(400);
        await get(path + '/store', staff.cookie).expect(200);
        await change('put', path + '/store', staff.cookie).send({ ...fields, revision: 3, status: 'published' }).expect(403);
        const roster = await get(path + '/staff', owner.cookie).expect(200);
        const member = roster.body.members.find((entry: { role: string }) => entry.role === 'staff');
        await change('patch', path + '/staff/members/' + member.id, owner.cookie).send({ role: 'manager' }).expect(204);
        await change('put', path + '/store', staff.cookie).send({ ...fields, revision: 3, status: 'draft' }).expect(403);
        await change('put', path + '/store', staff.cookie).send({ ...fields, revision: 3, status: 'published', description: 'Updated copy.' }).expect(200);
        await change('delete', path + '/staff/members/' + member.id, owner.cookie).send({}).expect(204);
        await get(path + '/store', staff.cookie).expect(404);
        await change('put', path + '/store', owner.cookie).send({ ...fields, revision: 4 }).expect(200);
        await get(storefront).expect(404);
        await get(storefront + '/assets/logo').expect(404);
    });

    it('moderates, publishes, and archives products within a merchant and valid marketplace', async () => {
        const owner = await createSeller('catalog-owner@example.test');
        const other = await createSeller('catalog-other@example.test');
        const reviewer = 'catalog-reviewer@example.test';
        await User.create({ name: 'Catalog reviewer', email: reviewer, role: 'admin', verifiedAt: new Date(), passwordHash: await hashPassword(password) });
        const admin = await signIn(reviewer);
        const path = api + '/merchants/' + owner.merchantId;
        const catalog = path + '/products';
        const get = (url: string, cookie?: string) => request(app).get(url).set('Cookie', cookie ?? '');
        const send = (method: 'post' | 'put' | 'delete', url: string, cookie = owner.cookie) =>
            request(app)[method](url).set('Origin', origin).set('Cookie', cookie);
        const hoodie = {
            name: 'Fixture hoodie', sku: 'ISOLATED-SKU', category: 'clothing', marketplace: 'FASHIONWORLD',
            description: 'Disposable listing fixture.', currency: 'INR', priceMinor: 50000,
        };
        await send('post', catalog).send(hoodie).expect(403);
        await Merchant.updateMany({ _id: { $in: [owner.merchantId, other.merchantId] } }, { $set: { status: 'approved' } });
        await send('put', path + '/store').send({
            name: 'Catalog fixture', slug: 'catalog-fixture', description: 'Isolated fixture storefront.',
            publicEmail: '', shippingPolicy: 'Fixture shipping.', returnPolicy: 'Fixture returns.', accent: '#6840c7', status: 'published', revision: 0,
        }).expect(200);
        await send('post', catalog).send({ ...hoodie, marketplace: 'DIGITALWORLD' }).expect(400);
        await send('post', catalog).send({ ...hoodie, priceMinor: 50.5 }).expect(400);
        const created = await send('post', catalog).send(hoodie).expect(201);
        const item = catalog + '/' + created.body.id;
        const decision = api + '/admin/products/' + created.body.id + '/decision';
        const published = api + '/public/stores/catalog-fixture/products';
        const otherPath = api + '/merchants/' + other.merchantId + '/products';
        await send('post', catalog).send(hoodie).expect(409);
        await send('post', otherPath, other.cookie).send(hoodie).expect(201);
        await get(item, other.cookie).expect(404);
        await send('put', item, other.cookie).send({ revision: 1, details: hoodie }).expect(404);
        expect((await get(published).expect(200)).body.items).toEqual([]);
        await send('post', item + '/transition').send({ action: 'submit', revision: 1 }).expect(400);
        const logo = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAJoBfm0AAAAASUVORK5CYII=';
        const asset = await send('post', item + '/images').send({ mime: 'image/png', revision: 1, contents: logo }).expect(201);
        const image = item + '/images/' + asset.body.id;
        await get(image, other.cookie).expect(404);
        await send('put', item).send({ revision: 2, details: { ...hoodie, tryOn: { channel: 'OPENWEAR', garmentCategory: 'tops', imageId: asset.body.id } } }).expect(204);
        await send('delete', image).send({ revision: 3 }).expect(409);
        await send('post', item + '/transition').send({ action: 'submit', revision: 3 }).expect(204);
        await send('post', decision).send({ decision: 'approve', revision: 4 }).expect(403);
        await send('post', decision, admin).send({ decision: 'approve', revision: 4 }).expect(204);
        await send('post', item + '/transition').send({ action: 'publish', revision: 5 }).expect(204);
        const rows = await get(published).expect(200);
        expect(rows.body.items[0].sku).toBe(hoodie.sku);
        expect(rows.body.items[0].tryOn.channel).toBe('OPENWEAR');
        await get(published + '/' + created.body.id + '/images/' + asset.body.id).expect(200);
        expect((await get(catalog + '?q=isolated&marketplace=FASHIONWORLD&status=published', owner.cookie).expect(200)).body.total).toBe(1);
        await send('post', catalog + '/bulk').send({ action: 'archive', items: [{ id: created.body.id, revision: 6 }] }).expect(204);
        expect((await get(published).expect(200)).body.items).toEqual([]);
        await send('post', item + '/transition').send({ action: 'restore', revision: 7 }).expect(204);
        await send('post', catalog + '/import').send({ products: [{ ...hoodie, sku: 'IMPORT-01' }, { ...hoodie, sku: 'IMPORT-01' }] }).expect(409);
        expect((await get(catalog + '?q=IMPORT-01', owner.cookie).expect(200)).body.total).toBe(0);
        await send('post', item + '/duplicate').send({ sku: 'COPY-01' }).expect(201);
        await get(catalog + '/export', owner.cookie).expect(200);
    });
});
