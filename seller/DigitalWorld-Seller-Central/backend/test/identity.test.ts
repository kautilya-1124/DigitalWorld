import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { digest } from '../src/middleware/identity.js';
import { hasIndexes, Membership, SellerSession, User } from '../src/models/identity.js';
import { Types } from 'mongoose';
import { AuthThrottle } from '../src/models/auth-throttle.js';
import type { MailPurpose } from '../src/services/mail.js';
import { startLocalMongo } from './support/local-mongo.js';

const config = parseEnv({ NODE_ENV: 'test' });
const mail = new Map<string, string>();
const app = createApp(config, () => true, {
    ready: () => true,
    mail: async (email: string, purpose: MailPurpose, value: string) => { mail.set(email + purpose, value); },
});
const base = '/api/v1/auth';
const password = 'local test merchant phrase 1';
const replacement = 'local updated merchant phrase 2';

describe('merchant identity against a disposable MongoDB replica set', () => {
    let close: (() => Promise<void>) | undefined;
    beforeAll(async () => { close = await startLocalMongo(); });
    afterAll(async () => { await close?.(); });

    async function register(email: string) {
        await request(app).post(base + '/register').set('Origin', config.FRONTEND_ORIGIN)
            .send({ email, password, name: 'Test Seller', merchantName: 'Isolated fixture' }).expect(202);
    }
    async function verify(email: string) {
        const token = mail.get(email + 'verify');
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        await request(app).post(base + '/verify').set('Origin', config.FRONTEND_ORIGIN).send({ token }).expect(204);
        await request(app).post(base + '/verify').set('Origin', config.FRONTEND_ORIGIN).send({ token }).expect(400);
    }
    function login(email: string, submitted = password, remember = false) {
        return request(app).post(base + '/login').set('Origin', config.FRONTEND_ORIGIN).send({ email, password: submitted, remember });
    }
    function session(cookie: string) {
        return request(app).get(base + '/session').set('Cookie', cookie);
    }

    it('registers, verifies, scopes two merchants, rotates sessions, and resets passwords', async () => {
        expect(await hasIndexes()).toBe(true);
        const alice = 'seller-a@example.test';
        const bob = 'seller-b@example.test';
        await register(alice);
        await register(bob);
        await login(alice).expect(403);
        await verify(alice);
        await verify(bob);
        const stored = await User.findOne({ email: alice }).select('+passwordHash');
        expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
        const signedIn = await login(alice, password, true).expect(204);
        const header = signedIn.headers['set-cookie'][0] as string;
        expect(header).toContain('HttpOnly');
        expect(header).toContain('SameSite=Lax');
        expect(header).toContain('Expires=');
        const cookie = header.split(';')[0];
        const other = await login(bob).expect(204);
        expect(other.headers['set-cookie'][0]).not.toContain('Expires=');
        const otherCookie = other.headers['set-cookie'][0].split(';')[0];
        const { body } = await session(cookie).expect(200);
        const { body: otherSession } = await session(otherCookie).expect(200);
        expect(body.merchants).toHaveLength(1);
        expect(otherSession.merchants).toHaveLength(1);
        const own = '/api/v1/merchants/' + body.merchants[0].id;
        const foreign = '/api/v1/merchants/' + otherSession.merchants[0].id;
        await request(app).get(own).set('Cookie', cookie).expect(200);
        await request(app).get(foreign).set('Cookie', cookie).expect(404);
        await request(app).get('/api/v1/admin/access').set('Cookie', cookie).expect(403);
        await request(app).post(base + '/logout').set('Cookie', cookie).send({}).expect(403);
        await session(cookie).expect(200);
        await SellerSession.updateOne({ digest: digest(cookie.split('=')[1]) }, { rotatedAt: new Date(Date.now() - 16 * 60_000) });
        const rotation = await request(app).post(base + '/session/rotate')
            .set('Origin', config.FRONTEND_ORIGIN).set('Cookie', cookie).send({}).expect(204);
        const rotated = rotation.headers['set-cookie'][0].split(';')[0];
        expect(rotated).not.toBe(cookie);
        await session(cookie).expect(401);
        await session(rotated).expect(200);

        await request(app).post(base + '/forgot-password').set('Origin', config.FRONTEND_ORIGIN).send({ email: alice }).expect(202);
        const token = mail.get(alice + 'reset');
        await request(app).post(base + '/reset').set('Origin', config.FRONTEND_ORIGIN).send({ token, password: replacement }).expect(204);
        await request(app).post(base + '/reset').set('Origin', config.FRONTEND_ORIGIN).send({ token, password: replacement }).expect(400);
        await session(rotated).expect(401);
        await session(otherCookie).expect(200);
        await login(alice).expect(401);
        const next = await login(alice, replacement).expect(204);
        const refreshed = next.headers['set-cookie'][0].split(';')[0];
        const activity = await request(app).get(base + '/activity').set('Cookie', refreshed).expect(200);
        expect(activity.body.items.map((item: { event: string }) => item.event)).toContain('password_reset');
        await request(app).post(base + '/logout').set('Origin', config.FRONTEND_ORIGIN).set('Cookie', refreshed).send({}).expect(204);
        await session(refreshed).expect(401);
    });

    it('throttles repeated login attempts for a single address', async () => {
        for (let attempt = 0; attempt < 8; attempt++) await login('throttle@example.test').expect(401);
        await login('throttle@example.test').expect(429);
    });

    it('disables registration explicitly when email is unavailable', async () => {
        const withoutMail = createApp(config, () => true, { ready: () => true });
        const result = await request(withoutMail).post(base + '/register').set('Origin', config.FRONTEND_ORIGIN).send({}).expect(503);
        expect(result.body.code).toBe('EMAIL_UNAVAILABLE');
    });

    it('shares sign-in limits across API instances and resets expired counters', async () => {
        const env = parseEnv({ NODE_ENV: 'test', AUTH_THROTTLE_STORE: 'mongo', AUTH_THROTTLE_KEY: 'c'.repeat(64) });
        let prepared = true;
        const instance = () => createApp(env, () => true, { ready: () => true, authThrottleReady: () => prepared });
        const instances = [instance(), instance()];
        const loginOn = (target: ReturnType<typeof instance>, address: string) => request(target).post(base + '/login')
            .set('Origin', env.FRONTEND_ORIGIN).send({ email: address, password });
        const address = 'shared-throttle@example.test';
        for (let attempt = 0; attempt < 8; attempt++) await loginOn(instances[attempt % 2], attempt % 2 ? address.toUpperCase() : address).expect(401);
        expect((await loginOn(instances[0], address).expect(429)).body.code).toBe('AUTH_THROTTLED');
        const counters = await AuthThrottle.find().lean();
        expect(counters.map(row => row.hits)).toEqual([9, 9]);
        expect(counters.every(row => /^[a-f\d]{64}$/.test(row._id))).toBe(true);
        await AuthThrottle.updateMany({}, { expiresAt: new Date(0) });
        await loginOn(instances[1], address).expect(401);
        prepared = false;
        expect((await loginOn(instances[0], address).expect(503)).body.code).toBe('AUTH_THROTTLE_UNAVAILABLE');
    });

    it('uses the membership index for a dashboard account lookup', async () => {
        const userId = new Types.ObjectId();
        await Membership.insertMany(Array.from({ length: 250 }, () => ({ userId: new Types.ObjectId(), merchantId: new Types.ObjectId(), role: 'owner' })));
        await Membership.create({ userId, merchantId: new Types.ObjectId(), role: 'owner' });
        const query = () => Membership.find({ userId }).select('merchantId role').limit(100);
        const baseline = await query().hint('_id_').explain('executionStats');
        const indexed = await query().explain('executionStats');
        expect(baseline.executionStats.totalDocsExamined).toBeGreaterThanOrEqual(251);
        expect(indexed.executionStats.totalDocsExamined).toBe(1);
        expect(indexed.executionStats.nReturned).toBe(1);
    });

    it('uses a host-scoped Secure cookie and rejects expired sessions', async () => {
        const production = parseEnv({
            NODE_ENV: 'production',
            FRONTEND_ORIGIN: 'https://seller.example.test',
            MONGODB_URI: 'mongodb://127.0.0.1:1',
            MONGODB_DB_NAME: 'seller_isolated_test',
        });
        const productionApp = createApp(production, () => true, { ready: () => true });
        const address = 'secure-cookie@example.test';
        await register(address);
        await verify(address);
        const response = await request(productionApp).post(base + '/login').set('Origin', production.FRONTEND_ORIGIN)
            .send({ email: address, password }).expect(204);
        const header = response.headers['set-cookie'][0] as string;
        expect(header).toMatch(/^__Host-seller-session=/);
        expect(header).toContain('Secure');
        expect(header).toContain('Path=/');
        expect(header).not.toContain('Domain=');
        const cookie = header.split(';')[0];
        await request(productionApp).get(base + '/session').set('Cookie', cookie).expect(200);
        await SellerSession.updateOne({ digest: digest(cookie.split('=')[1]) }, { expiresAt: new Date(Date.now() - 1000) });
        await request(productionApp).get(base + '/session').set('Cookie', cookie).expect(401);
    });
});
