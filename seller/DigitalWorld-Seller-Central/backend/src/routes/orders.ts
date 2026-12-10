import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { storefrontAuthentication } from '../middleware/storefront.js';
import { fulfillmentStates, paymentStates, SellerOrder } from '../models/order.js';
import { objectId } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { privateOnboardingStorage } from '../services/onboarding.js';
import { applySellerOrderAction, externalOrderId, ingestOrder, orderAction, quoteOrder, recipientSchema } from '../services/orders.js';

const filter = z.object({
    q: externalOrderId.optional(), fulfillment: z.enum(fulfillmentStates).optional(), payment: z.enum(paymentStates).optional(),
    from: z.iso.datetime().optional(), through: z.iso.datetime().optional(), before: objectId.optional(),
}).strict();
const missing = () => new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found.');
const summary = 'marketplace externalOrderId currency totalMinor fulfillment payment paymentMethod revision createdAt reservationExpiresAt';

function csvCell(value: string | number | Date) {
    const text = value instanceof Date ? value.toISOString() : String(value);
    return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
}

export function createOrdersRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent, promotionsReady: () => boolean) {
    const router = Router();
    const path = '/merchants/:merchantId/orders';
    const key = env.ORDERS_ENCRYPTION_KEY ? Buffer.from(env.ORDERS_ENCRYPTION_KEY, 'hex') : undefined;
    const verifyStorefront = storefrontAuthentication(env.STOREFRONT_INTEGRATION_TOKEN);

    router.use(path, (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'ORDERS_UNAVAILABLE', 'Order services are temporarily unavailable.'));
        next();
    }, browserWrites(env));

    router.post(['/integrations/orders', '/integrations/orders/quote'], async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready() || !key) {
            throw new ApiError(503, 'STOREFRONT_NOT_CONNECTED', 'The storefront order integration requires configuration.');
        }
        verifyStorefront(req.get('authorization'));
        if (!req.is('application/json')) throw new ApiError(415, 'JSON_REQUIRED', 'Send an application/json body.');
        if (/\/quote\/?$/i.test(req.path)) {
            if (!promotionsReady()) throw new ApiError(503, 'PROMOTIONS_UNAVAILABLE', 'Promotion services are temporarily unavailable.');
            res.json(await quoteOrder(req.body, key));
            return;
        }
        const receipt = await ingestOrder(req.body, key, publish, promotionsReady);
        res.status(receipt.replay ? 200 : 201).json(receipt);
    });

    router.get(path, async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        const input = filter.parse(req.query);
        const rows = await SellerOrder.find({
            merchantId: merchant._id,
            ...(input.before && { _id: { $lt: input.before } }),
            ...(input.q && { externalOrderId: input.q }),
            ...(input.fulfillment && { fulfillment: input.fulfillment }),
            ...(input.payment && { payment: input.payment }),
            ...((input.from || input.through) && { createdAt: {
                ...(input.from && { $gte: new Date(input.from) }), ...(input.through && { $lte: new Date(input.through) }),
            } }),
        }).select(summary).sort({ _id: -1 }).limit(26).lean();
        res.json({ items: rows.slice(0, 25), next: rows.length > 25 ? rows[24]._id : null, storefrontConfigured: Boolean(key && env.STOREFRONT_INTEGRATION_TOKEN) });
    });

    router.get(path + '/export', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId), ['owner', 'manager']);
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const rows = await SellerOrder.find({ merchantId: merchant._id, ...(before && { _id: { $lt: before } }) })
            .select(summary).sort({ _id: -1 }).limit(501).lean();
        const headers = 'Seller order,Checkout reference,Marketplace,Currency,Total minor units,Fulfillment,Payment,Created';
        const csv = rows.slice(0, 500).map(item => [
            item._id.toString(), item.externalOrderId, item.marketplace, item.currency, item.totalMinor, item.fulfillment, item.payment, item.createdAt,
        ].map(csvCell).join(','));
        if (rows.length > 500) res.set('X-Next-Cursor', rows[499]._id.toString());
        res.attachment('seller-orders.csv').type('text/csv').send([headers, ...csv].join('\r\n'));
    });

    router.get(path + '/:orderId', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        const data = await SellerOrder.findOne({ _id: objectId.parse(req.params.orderId), merchantId: merchant._id }).select('+recipientCipher').lean();
        if (!data) throw missing();
        const { recipientCipher, lines, ...fields } = data;
        if (recipientCipher && !key) throw new ApiError(503, 'ORDER_PRIVATE_DATA_UNAVAILABLE', 'Private fulfillment details are temporarily unavailable.');
        const recipient = recipientCipher && key ? recipientSchema.parse(privateOnboardingStorage(key)
            .open(merchant._id.toString() + ':' + data.marketplace + ':' + data.externalOrderId, recipientCipher)) : undefined;
        res.json({
            ...fields,
            recipient,
            lines: lines.map(({ productId, variantId, warehouseId, sku, name, quantity, unitPriceMinor, discountMinor }) =>
                ({ productId, variantId, warehouseId, sku, name, quantity, unitPriceMinor, discountMinor })),
        });
    });

    router.post(path + '/actions', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant, membership } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        const { items } = z.object({ items: z.array(orderAction).min(1).max(25) }).strict().parse(req.body);
        if (membership.role === 'staff' && items.some(item => item.action === 'cancel')) {
            throw new ApiError(403, 'ROLE_REQUIRED', 'Only owners and managers can cancel orders.');
        }
        await mongoose.connection.transaction(async session => {
            for (const item of items) await applySellerOrderAction(merchant._id, user._id, item, session, publish);
        });
        res.status(204).end();
    });

    return router;
}
