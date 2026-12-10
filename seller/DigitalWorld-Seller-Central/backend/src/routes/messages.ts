import { Router } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { storefrontAuthentication } from '../middleware/storefront.js';
import { OrderConversation } from '../models/messages.js';
import { SellerOrder } from '../models/order.js';
import { marketplace, objectId } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { messageInput, orderMessages, unread } from '../services/messages.js';
import { externalOrderId } from '../services/orders.js';

const orderFields = 'merchantId marketplace externalOrderId';
const historyQuery = z.object({ before: z.coerce.number().int().positive().optional() });
const buyerQuery = historyQuery.extend({ marketplace, externalOrderId }).strict();
const route = '/merchants/:merchantId/messages';
const integration = '/integrations/order-messages/:orderId';
const unavailable = () => new ApiError(503, 'MESSAGES_UNAVAILABLE', 'Order messages are temporarily unavailable.');
const missing = () => new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found.');

export function createMessagesRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    const verifyStorefront = storefrontAuthentication(env.STOREFRONT_INTEGRATION_TOKEN);
    const messages = env.ORDERS_ENCRYPTION_KEY && orderMessages(Buffer.from(env.ORDERS_ENCRYPTION_KEY, 'hex'), publish);
    const getService = () => {
        if (!ready() || !messages) throw unavailable();
        return messages;
    };
    router.use([route, integration], (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        next();
    });
    router.use(route, browserWrites(env));

    router.get(route, async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        getService();
        const { before } = z.object({ before: z.string().regex(/^\d{1,15}:[a-f\d]{24}$/).optional() }).strict().parse(req.query);
        const [timestamp, orderId] = before?.split(':') ?? [];
        const date = timestamp ? new Date(Number(timestamp)) : undefined;
        const list = await OrderConversation.find({
            merchantId: merchant._id,
            ...(date && { $or: [{ updatedAt: { $lt: date } }, { updatedAt: date, _id: { $lt: orderId } }] }),
        }).sort({ updatedAt: -1, _id: -1 }).limit(26).lean();
        res.json({
            items: list.slice(0, 25).map(row => ({
                orderId: row._id, externalOrderId: row.externalOrderId, marketplace: row.marketplace,
                updatedAt: row.updatedAt, unread: unread(row),
            })),
            next: list.length > 25 ? list[24].updatedAt.getTime() + ':' + list[24]._id : null,
        });
    });

    router.route(route + '/:orderId').get(async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        const service = getService();
        const order = await SellerOrder.findOne({ _id: objectId.parse(req.params.orderId), merchantId: merchant._id }).select(orderFields).lean();
        if (!order) throw missing();
        const { before } = historyQuery.strict().parse(req.query);
        const thread = await OrderConversation.findOne({ _id: order._id, merchantId: merchant._id }).lean();
        const history = await service.list(order._id, before);
        res.json({ ...history, unread: thread ? unread(thread) : false });
    }).post(async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        const service = getService();
        const order = await SellerOrder.findOne({ _id: objectId.parse(req.params.orderId), merchantId: merchant._id }).select(orderFields).lean();
        if (!order) throw missing();
        const result = await service.post(order, 'merchant', messageInput.parse(req.body), user._id);
        res.status(result.replay ? 200 : 201).json(result);
    });

    router.post(route + '/:orderId/read', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        getService();
        const { through } = z.object({ through: z.number().int().positive() }).strict().parse(req.body);
        const changed = await OrderConversation.updateOne({
            _id: objectId.parse(req.params.orderId), merchantId: merchant._id, sequence: { $gte: through },
        }, { $max: { readThrough: through } }, { timestamps: false });
        if (!changed.matchedCount) throw missing();
        res.sendStatus(204);
    });

    // The storefront authenticates its customer and authorizes the checkout before calling this service.
    router.route(integration).get(async (req, res) => {
        verifyStorefront(req.get('authorization'));
        const service = getService();
        const { before, ...checkout } = buyerQuery.parse(req.query);
        const order = await SellerOrder.findOne({ _id: objectId.parse(req.params.orderId), ...checkout }).select(orderFields).lean();
        if (!order) throw missing();
        res.json(await service.list(order._id, before));
    }).post(async (req, res) => {
        verifyStorefront(req.get('authorization'));
        const service = getService();
        if (!req.is('application/json')) throw new ApiError(415, 'JSON_REQUIRED', 'Send an application/json body.');
        const checkout = buyerQuery.omit({ before: true }).parse(req.query);
        const order = await SellerOrder.findOne({ _id: objectId.parse(req.params.orderId), ...checkout }).select(orderFields).lean();
        if (!order) throw missing();
        const result = await service.post(order, 'buyer', messageInput.parse(req.body));
        res.status(result.replay ? 200 : 201).json(result);
    });
    return router;
}
