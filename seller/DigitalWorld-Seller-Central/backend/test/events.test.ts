import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { MerchantEvent } from '../src/models/events.js';
import { Merchant, Membership, User } from '../src/models/identity.js';
import { hashPassword } from '../src/services/identity.js';
import { attachMerchantEvents } from '../src/sockets/merchant-events.js';
import { startLocalMongo } from './support/local-mongo.js';

const env = parseEnv({ NODE_ENV: 'test' });
const app = createApp(env, () => true, { ready: () => true, eventsReady: () => true });
const password = 'disposable events test passphrase';
let server: Server;
let stop: (() => void) | undefined;
let close: (() => Promise<void>) | undefined;
const active: Socket[] = [];

beforeAll(async () => {
    close = await startLocalMongo();
    await new Promise<void>((resolve, reject) => {
        server = app.listen(0, '127.0.0.1', resolve);
        server.once('error', reject);
    });
    stop = attachMerchantEvents(server, env, () => true);
});

afterAll(async () => {
    active.forEach(socket => socket.close());
    stop?.();
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await close?.();
});

async function setup(email: string) {
    const merchant = await Merchant.create({ name: 'Disposable event fixture', status: 'approved' });
    const user = await User.create({ email, name: 'Event fixture', passwordHash: await hashPassword(password), verifiedAt: new Date() });
    const membership = await Membership.create({ userId: user._id, merchantId: merchant._id, role: 'owner' });
    const login = await request(app).post('/api/v1/auth/login').set('Origin', env.FRONTEND_ORIGIN).send({ email, password }).expect(204);
    return { merchant, membership, cookie: login.headers['set-cookie'][0].split(';')[0] as string };
}

function client(cookie: string, origin = env.FRONTEND_ORIGIN, reconnect = true) {
    const port = (server.address() as AddressInfo).port;
    const socket = io('http://127.0.0.1:' + port, {
        path: '/seller-socket', transports: ['websocket'], autoConnect: false, forceNew: true,
        extraHeaders: { Origin: origin, Cookie: cookie },
        reconnection: reconnect, reconnectionDelay: 150, reconnectionDelayMax: 500,
    });
    active.push(socket);
    return socket;
}

function expectEvent<T = unknown>(socket: Socket, name: string) {
    return new Promise<T>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out waiting for ' + name)), 8000);
        socket.once(name, result => { clearTimeout(timeout); resolve(result as T); });
    });
}

it('delivers committed Mongo events only to current authenticated merchant rooms', async () => {
    const one = await setup('event-owner@example.test');
    const two = await setup('event-other@example.test');
    const oneSocket = client(one.cookie);
    const twoSocket = client(two.cookie);
    const connected = Promise.all([expectEvent(oneSocket, 'connect'), expectEvent(twoSocket, 'connect')]);
    oneSocket.connect();
    twoSocket.connect();
    await connected;
    const denied = client('', env.FRONTEND_ORIGIN, false);
    const unauthenticated = expectEvent<Error>(denied, 'connect_error');
    denied.connect();
    expect((await unauthenticated).message).toContain('Authentication required');
    const foreignOrigin = client(one.cookie, 'https://foreign.example.test', false);
    const rejected = expectEvent(foreignOrigin, 'connect_error');
    foreignOrigin.connect();
    await rejected;
    const delivered = expectEvent<{ id: string; merchantId: string }>(oneSocket, 'merchant-event');
    const unrelated: string[] = [];
    twoSocket.on('merchant-event', (value: { id: string }) => unrelated.push(value.id));
    const item = await MerchantEvent.create({ merchantId: one.merchant._id, subjectId: one.merchant._id, type: 'dashboard.refresh' });
    expect(await delivered).toMatchObject({ id: item._id.toString(), merchantId: one.merchant._id.toString() });
    await wait(150);
    expect(unrelated).toEqual([]);
    const resource = '/api/v1/merchants/' + one.merchant._id + '/events';
    await request(app).get(resource).set('Cookie', two.cookie).expect(404);
    const stored = await request(app).get(resource).set('Cookie', one.cookie).expect(200);
    expect(stored.body.items[0].id).toBe(item._id.toString());
    const closed = expectEvent(oneSocket, 'disconnect');
    await Membership.deleteOne({ _id: one.membership._id });
    await MerchantEvent.create({ merchantId: one.merchant._id, subjectId: one.merchant._id, type: 'dashboard.refresh' });
    await closed;
});
