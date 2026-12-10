import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { mongo } from 'mongoose';
import type { Env } from '../config/env.js';
import { authenticate, requireMerchant } from '../middleware/identity.js';
import { MerchantEvent } from '../models/events.js';
import { Merchant, Membership } from '../models/identity.js';
import { eventMessage } from '../services/events.js';

type EventMessage = ReturnType<typeof eventMessage>;
type EventDocument = Parameters<typeof eventMessage>[0];
type ServerMessages = { 'merchant-event': (event: EventMessage) => void };
type SocketState = { rooms: string[] };
const room = (merchantId: string) => 'merchant:' + merchantId;

export function attachMerchantEvents(server: HttpServer, env: Env, ready: () => boolean) {
    let watching = false;
    const io = new Server<Record<string, never>, ServerMessages, Record<string, never>, SocketState>(server, {
        path: '/seller-socket',
        transports: ['websocket'],
        maxHttpBufferSize: 4096,
        connectTimeout: 10_000,
        serveClient: false,
        allowRequest: (req, callback) => callback(null, ready() && watching && req.headers.origin === env.FRONTEND_ORIGIN),
    });

    io.use(async (socket, next) => {
        try {
            const { user } = await authenticate(socket.request, env);
            const memberships = await Membership.find({ userId: user._id }).select('merchantId').limit(101).lean();
            const merchants = await Merchant.find({ _id: { $in: memberships.map(item => item.merchantId) }, status: { $ne: 'suspended' } }).select('_id').lean();
            socket.data.rooms = merchants.map(item => room(item._id.toString()));
            next();
        } catch {
            next(new Error('Authentication required'));
        }
    });
    io.on('connection', socket => { void socket.join(socket.data.rooms); });

    let stopped = false;
    let stream: mongo.ChangeStream<EventDocument> | undefined;
    let retry: NodeJS.Timeout | undefined;

    async function relay(event: EventMessage) {
        const targets = await io.in(room(event.merchantId)).fetchSockets();
        await Promise.all(targets.map(async socket => {
            try {
                const { user } = await authenticate({ headers: socket.handshake.headers }, env);
                await requireMerchant(user._id, event.merchantId);
                socket.emit('merchant-event', event);
            } catch {
                socket.disconnect(true);
            }
        }));
    }

    async function follow() {
        if (stopped) return;
        const database = MerchantEvent.db.db;
        if (!ready() || !database) {
            retry = setTimeout(() => void follow(), 1000).unref();
            return;
        }
        const current = database.collection<EventDocument>(MerchantEvent.collection.name).watch(
            [{ $match: { operationType: 'insert' } }], { maxAwaitTimeMS: 1000 },
        );
        stream = current;
        try {
            const candidate = await current.tryNext();
            watching = true;
            if (!stopped && candidate?.operationType === 'insert') await relay(eventMessage(candidate.fullDocument));
            for await (const change of current) {
                if (!stopped && change.operationType === 'insert') await relay(eventMessage(change.fullDocument));
            }
        } catch {
            if (!stopped) io.disconnectSockets(true);
        } finally {
            watching = false;
            await current.close().catch(() => undefined);
            if (!stopped) retry = setTimeout(() => void follow(), 1500).unref();
        }
    }
    void follow();
    return () => {
        stopped = true;
        watching = false;
        clearTimeout(retry);
        io.disconnectSockets(true);
        io.engine.close();
        void stream?.close().catch(() => undefined);
    };
}
