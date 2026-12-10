import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { Warehouse } from '../models/inventory.js';
import { SellerOrder } from '../models/order.js';
import { Shipment, ShippingMethod, shipmentStates } from '../models/shipping.js';
import { currencies, objectId, revision, stockCode } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { privateOnboardingStorage } from '../services/onboarding.js';
import { recipientSchema } from '../services/orders.js';

const shippingMethod = z.object({
    code: stockCode, name: z.string().trim().min(2).max(100), rateMinor: z.number().int().min(0).max(1000000000), currency: currencies, active: z.boolean(),
}).strict();
const conflict = () => new ApiError(409, 'SHIPMENT_CHANGED', 'Reload the shipment before trying another action.');
const missing = () => new ApiError(404, 'SHIPMENT_NOT_FOUND', 'Shipment or order not found.');
const quote = (value: string) => value.replaceAll(/[\r\n]+/g, ' ');

export function createShippingRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    const methods = '/merchants/:merchantId/shipping/methods';
    const shipments = '/merchants/:merchantId/orders/:orderId/shipments';
    router.use([methods, shipments], (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'SHIPPING_UNAVAILABLE', 'Shipment management is temporarily unavailable.'));
        next();
    }, browserWrites(env));

    async function member(req: Request, roles?: string[]) {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId), roles);
        return { user, merchantId: merchant._id };
    }

    router.get(methods, async (req, res) => {
        const { merchantId } = await member(req);
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const items = await ShippingMethod.find({ merchantId, ...(before && { _id: { $lt: before } }) }).sort({ _id: -1 }).limit(51).lean();
        res.json({ items: items.slice(0, 50), next: items.length > 50 ? items[49]._id : null });
    });
    router.put(methods, async (req, res) => {
        const { merchantId } = await member(req, ['owner', 'manager']);
        const input = shippingMethod.parse(req.body);
        await ShippingMethod.updateOne({ merchantId, code: input.code }, { $set: input }, { upsert: true });
        res.status(204).end();
    });

    router.get(shipments, async (req, res) => {
        const { merchantId } = await member(req);
        const orderId = objectId.parse(req.params.orderId);
        const order = await SellerOrder.findOne({ _id: orderId, merchantId }).select('lines.warehouseId').lean();
        if (!order) throw missing();
        const [items, warehouses] = await Promise.all([
            Shipment.find({ merchantId, orderId }).sort({ _id: 1 }).lean(),
            Warehouse.find({ merchantId, _id: { $in: order.lines.map(item => item.warehouseId) } }).select('name code').lean(),
        ]);
        res.json({ items, warehouses, courierProviderConfigured: false });
    });

    router.post(shipments, async (req, res) => {
        const { user, merchantId } = await member(req);
        const orderId = objectId.parse(req.params.orderId);
        const input = z.object({
            warehouseId: objectId, courier: z.string().trim().min(2).max(60),
            trackingNumber: z.string().trim().min(3).max(100).regex(/^[A-Z0-9_-]+$/i).toUpperCase(), revision,
        }).strict().parse(req.body);
        try {
            const shipmentId = await mongoose.connection.transaction(async session => {
                const order = await SellerOrder.findOne({ _id: orderId, merchantId, revision: input.revision, fulfillment: 'packed' }).session(session);
                if (!order || !order.lines.some(item => item.warehouseId.toString() === input.warehouseId)) throw conflict();
                const [shipment] = await Shipment.create([{
                    merchantId, orderId, warehouseId: input.warehouseId, courier: input.courier, trackingNumber: input.trackingNumber,
                    history: [{ status: 'created', at: new Date(), actor: user._id }],
                }], { session });
                order.revision += 1;
                await order.save({ session });
                await publish(merchantId, 'dashboard.refresh', order._id, session);
                return shipment._id;
            });
            res.status(201).json({ id: shipmentId });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
                throw new ApiError(409, 'SHIPMENT_EXISTS', 'This order and warehouse, or the courier tracking number, already has a shipment.');
            }
            throw error;
        }
    });

    router.post(shipments + '/:shipmentId/status', async (req, res) => {
        const { user, merchantId } = await member(req);
        const orderId = objectId.parse(req.params.orderId);
        const shipmentId = objectId.parse(req.params.shipmentId);
        const input = z.object({ status: z.enum(shipmentStates), revision, note: z.string().trim().max(300).optional() }).strict().parse(req.body);
        const transitions: Record<string, string[]> = {
            created: ['in-transit'], 'in-transit': ['delivered', 'failed', 'returning'],
            failed: ['in-transit', 'returning'], returning: ['returned'], returned: [], delivered: [],
        };
        if (['failed', 'returning'].includes(input.status) && !input.note) {
            throw new ApiError(400, 'REASON_REQUIRED', 'Enter a reason for the delivery exception.');
        }
        await mongoose.connection.transaction(async session => {
            const shipment = await Shipment.findOne({ _id: shipmentId, orderId, merchantId, source: 'manual', revision: input.revision }).session(session);
            const order = await SellerOrder.findOne({ _id: orderId, merchantId, fulfillment: { $in: ['packed', 'shipped'] } }).session(session);
            if (!shipment || !order || !transitions[shipment.status]?.includes(input.status)) throw conflict();
            const at = new Date();
            shipment.revision += 1;
            shipment.status = input.status;
            shipment.history.push({ status: input.status, note: input.note, actor: user._id, at });
            await shipment.save({ session });
            const records = await Shipment.find({ merchantId, orderId }).session(session).lean();
            const byWarehouse = new Map(records.map(item => [item.warehouseId.toString(), item.status]));
            const states = [...new Set(order.lines.map(line => line.warehouseId.toString()))].map(id => byWarehouse.get(id));
            const complete = states.every(state => state === 'delivered' || state === 'returned');
            const inTransit = states.every(state => state && state !== 'created');
            const fulfillment = complete ? states.includes('returned') ? 'return-to-origin' : 'delivered' : inTransit ? 'shipped' : order.fulfillment;
            if (fulfillment !== order.fulfillment) {
                order.history.push({ state: fulfillment, at, actor: user._id });
                order.fulfillment = fulfillment;
            }
            order.revision += 1;
            await order.save({ session });
            await publish(merchantId, 'dashboard.refresh', order._id, session);
        });
        res.status(204).end();
    });

    router.get(shipments + '/:shipmentId/label', async (req, res) => {
        const { merchantId } = await member(req);
        const orderId = objectId.parse(req.params.orderId);
        const shipment = await Shipment.findOne({ _id: objectId.parse(req.params.shipmentId), orderId, merchantId }).lean();
        if (!shipment) throw missing();
        const order = await SellerOrder.findOne({ _id: orderId, merchantId }).select('+recipientCipher').lean();
        if (!order?.recipientCipher || !env.ORDERS_ENCRYPTION_KEY) throw new ApiError(503, 'LABEL_UNAVAILABLE', 'Address data is unavailable for this shipment.');
        const recipient = recipientSchema.parse(privateOnboardingStorage(Buffer.from(env.ORDERS_ENCRYPTION_KEY, 'hex'))
            .open(merchantId.toString() + ':' + order.marketplace + ':' + order.externalOrderId, order.recipientCipher));
        const sender = await Warehouse.findOne({ _id: shipment.warehouseId, merchantId }).lean();
        if (!sender?.address) throw missing();
        const label = [
            'Seller-prepared address label', shipment.courier + ' / ' + shipment.trackingNumber, '', 'Deliver to',
            recipient.name, recipient.line, recipient.city + ', ' + recipient.state + ' ' + recipient.postalCode, recipient.country, recipient.phone,
            '', 'Return address', sender.name, sender.address.line, sender.address.city + ', ' + sender.address.state + ' ' + sender.address.postalCode,
        ].map(quote).join('\n');
        res.attachment('shipment-address-label.txt').type('text/plain').send(label);
    });

    return router;
}
