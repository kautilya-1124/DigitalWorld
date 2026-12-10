import mongoose, { Types, type ClientSession, type InferSchemaType } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { Merchant } from '../models/identity.js';
import { OrderIngestion, SellerOrder } from '../models/order.js';
import { CheckoutPayment } from '../models/payment.js';
import { Product } from '../models/product.js';
import { ProductReview } from '../models/review.js';
import { OrderReturn } from '../models/returns.js';
import { Shipment } from '../models/shipping.js';
import { Store } from '../models/store.js';
import { marketplace, objectId, productFields } from './catalog.js';
import { retryUnique } from './inventory.js';
import { externalOrderId } from './orders.js';

export const checkoutReference = z.object({ marketplace, externalOrderId }).strict();
type Reference = z.infer<typeof checkoutReference>;
const missing = () => new ApiError(404, 'CHECKOUT_NOT_FOUND', 'Checkout not found.');

export async function publishedMerchant(slug: string) {
    const store = await Store.findOne({ slug, status: 'published' }).select('merchantId').lean();
    if (!store || !await Merchant.exists({ _id: store.merchantId, status: 'approved' })) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Listing not found.');
    }
    return store.merchantId;
}

export async function catalogFeed(market: string, before?: string) {
    const rows = await Product.aggregate<{ _id: Types.ObjectId; details: unknown; images: Types.ObjectId[]; storeSlug: string }>([
        { $match: { marketplace: market, status: 'published', ...(before && { _id: { $lt: new Types.ObjectId(before) } }) } },
        { $sort: { _id: -1 } },
        { $lookup: { from: Merchant.collection.name, localField: 'merchantId', foreignField: '_id',
            pipeline: [{ $match: { status: 'approved' } }, { $project: { _id: 1 } }], as: 'merchant' } },
        { $unwind: '$merchant' },
        { $lookup: { from: Store.collection.name, localField: 'merchantId', foreignField: 'merchantId',
            pipeline: [{ $match: { status: 'published' } }, { $project: { slug: 1 } }], as: 'store' } },
        { $unwind: '$store' },
        { $limit: 26 },
        { $project: { details: 1, images: 1, storeSlug: '$store.slug' } },
    ]).option({ maxTimeMS: 5000 });
    return { version: 1, marketplace: market, items: rows.slice(0, 25).map(row => ({ id: row._id,
        ...productFields.parse(row.details), images: row.images, storeSlug: row.storeSlug })), next: rows.length > 25 ? rows[24]._id : null };
}

async function checkoutIds(reference: Reference, session: ClientSession) {
    const receipt = await OrderIngestion.findOne(reference).select('sellerOrderIds').session(session).lean();
    if (!receipt?.sellerOrderIds.length) throw missing();
    return receipt.sellerOrderIds;
}

function byOrder<T extends { orderId: Types.ObjectId }>(records: T[]) {
    const index = new Map<string, T[]>();
    for (const record of records) {
        const id = record.orderId.toString();
        const group = index.get(id) ?? [];
        group.push(record);
        index.set(id, group);
    }
    return index;
}

export async function checkoutStatus(reference: Reference, available: { payments: boolean; shipping: boolean; returns: boolean }) {
    return mongoose.connection.transaction(async session => {
        const ids = await checkoutIds(reference, session);
        const orders = await SellerOrder.find({ _id: { $in: ids }, ...reference }).sort({ _id: 1 })
            .select('merchantId currency totalMinor payment paymentMethod fulfillment revision updatedAt').session(session).lean();
        if (orders.length !== ids.length) throw missing();
        const payment = available.payments ? await CheckoutPayment.findOne({ orderIds: { $all: ids, $size: ids.length } })
            .select('status currency amountMinor refundedMinor capturedAt').session(session).lean() : null;
        const scoped = { $or: orders.map(order => ({ orderId: order._id, merchantId: order.merchantId })) };
        const shipments = available.shipping ? byOrder(await Shipment.find(scoped).sort({ _id: 1 })
            .select('orderId status courier trackingNumber source updatedAt').session(session).lean()) : null;
        const returns = available.returns ? byOrder(await OrderReturn.find(scoped)
            .select('orderId state currency requestedMinor allocatedMinor updatedAt').session(session).lean()) : null;
        return { version: 1, ...reference, available,
            providerPayment: payment && { status: payment.status, currency: payment.currency, amountMinor: payment.amountMinor,
                refundedMinor: payment.refundedMinor, capturedAt: payment.capturedAt ?? null },
            orders: orders.map(order => {
                const key = order._id.toString();
                return { id: order._id, merchantId: order.merchantId, currency: order.currency, totalMinor: order.totalMinor,
                    payment: order.payment, paymentMethod: order.paymentMethod, fulfillment: order.fulfillment,
                    revision: order.revision, updatedAt: order.updatedAt,
                    shipments: shipments ? (shipments.get(key) ?? []).map(({ _id, status, courier, trackingNumber, source, updatedAt }) => ({
                        id: _id, status, courier, trackingNumber, source, updatedAt,
                    })) : null,
                    return: returns ? customerReturn(returns.get(key)?.[0]) : null,
                };
            }) };
    }, { readConcern: { level: 'snapshot' } });
}

function customerReturn(record?: InferSchemaType<typeof OrderReturn.schema>) {
    return record ? { state: record.state, currency: record.currency, requestedMinor: record.requestedMinor,
        allocatedMinor: record.allocatedMinor, updatedAt: record.updatedAt } : null;
}

export const reviewInput = checkoutReference.extend({ orderId: objectId, productId: objectId, rating: z.number().int().min(1).max(5) });

export async function recordReview({ orderId, productId, rating, ...reference }: z.infer<typeof reviewInput>) {
    return retryUnique(async session => {
        const ids = await checkoutIds(reference, session);
        if (!ids.some(id => id.equals(orderId))) throw missing();
        const order = await SellerOrder.findOne({ _id: orderId, ...reference, 'lines.productId': productId }).select('merchantId fulfillment').session(session).lean();
        if (!order) throw new ApiError(404, 'REVIEW_PURCHASE_NOT_FOUND', 'The product was not found on this seller order.');
        const key = { orderId: order._id, productId, merchantId: order.merchantId };
        const prior = await ProductReview.findOne(key).session(session).lean();
        if (prior) {
            if (prior.rating !== rating) throw new ApiError(409, 'REVIEW_EXISTS', 'This purchase already has a different product rating.');
            return { id: prior._id, replay: true };
        }
        if (order.fulfillment !== 'delivered') throw new ApiError(409, 'REVIEW_DELIVERY_REQUIRED', 'Ratings are available after delivery.');
        const [created] = await ProductReview.create([{ ...key, rating }], { session });
        return { id: created._id, replay: false };
    });
}

export async function reviewSummary(merchantId: Types.ObjectId, productId: string) {
    const [summary] = await ProductReview.aggregate<{ count: number; average: number }>([
        { $match: { merchantId, productId: new Types.ObjectId(productId) } },
        { $group: { _id: null, count: { $sum: 1 }, average: { $avg: '$rating' } } },
    ]).option({ maxTimeMS: 5000 });
    return { version: 1, count: summary?.count ?? 0, average: summary?.average ?? null };
}
