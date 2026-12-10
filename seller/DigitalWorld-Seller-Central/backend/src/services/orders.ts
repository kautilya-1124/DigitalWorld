import { createHmac } from 'node:crypto';
import type { ClientSession, Types } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { digest } from '../middleware/identity.js';
import { Merchant } from '../models/identity.js';
import { Balance, Reservation, Variant } from '../models/inventory.js';
import { OrderIngestion, SellerOrder } from '../models/order.js';
import { Product } from '../models/product.js';
import { Store } from '../models/store.js';
import { Shipment } from '../models/shipping.js';
import { CheckoutPayment } from '../models/payment.js';
import { marketplace, objectId } from './catalog.js';
import type { PublishMerchantEvent } from './events.js';
import { finalizeReservation, reserveStock, retryUnique, reverseCommittedReservation } from './inventory.js';
import { privateOnboardingStorage } from './onboarding.js';
import { checkoutCoupon, chooseCampaign, couponUnavailable, redeemCampaign } from './promotions.js';

const text = z.string().trim().min(2).max(120);
export const externalOrderId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}$/);
export const recipientSchema = z.object({
    name: text, phone: z.string().regex(/^\+?[0-9 -]{7,20}$/), line: text, city: text, state: text,
    postalCode: z.string().regex(/^[A-Za-z0-9 -]{3,12}$/), country: z.string().regex(/^[A-Z]{2}$/),
}).strict();
const checkoutLines = z.array(z.object({ variantId: objectId, warehouseId: objectId.optional(), quantity: z.number().int().min(1).max(1000) }).strict())
    .min(1).max(50).refine(lines => new Set(lines.map(line => line.variantId.toLowerCase())).size === lines.length);
const quoteSchema = z.object({
    marketplace, paymentMethod: z.enum(['online', 'cod']), lines: checkoutLines, coupon: checkoutCoupon.optional(),
}).strict();
const intakeSchema = quoteSchema.extend({
    externalOrderId, recipient: recipientSchema,
    providerOrderId: z.string().regex(/^order_[A-Za-z0-9]{6,64}$/).optional(),
    quoteId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).superRefine((value, context) => {
    if (value.providerOrderId && value.paymentMethod !== 'online') context.addIssue({ code: 'custom', path: ['providerOrderId'] });
    if (value.coupon && !value.quoteId) context.addIssue({ code: 'custom', path: ['quoteId'] });
});
const unavailable = () => new ApiError(409, 'ITEM_UNAVAILABLE', 'An order item is no longer available in this marketplace.');
const orderChanged = () => new ApiError(409, 'ORDER_CHANGED', 'Reload the order before trying another action.');
const holdDuration = 48 * 60 * 60_000;

function normalizeLines(lines: z.infer<typeof checkoutLines>) {
    return lines.map(line => ({
        ...line, variantId: line.variantId.toLowerCase(), warehouseId: line.warehouseId?.toLowerCase(),
    })).sort((left, right) => left.variantId.localeCompare(right.variantId));
}

async function allocateCheckout(input: z.infer<typeof quoteSchema>, records: ReturnType<typeof normalizeLines>, session: ClientSession) {
    const variants = await Variant.find({ _id: { $in: records.map(line => line.variantId) }, status: 'active' }).session(session).lean();
    const products = await Product.find({
        _id: { $in: variants.map(variant => variant.productId) }, status: 'published', marketplace: input.marketplace,
    }).select('merchantId details category').session(session).lean();
    const merchants = await Merchant.find({
        _id: { $in: variants.map(variant => variant.merchantId) }, status: 'approved',
    }).select('_id').session(session).lean();
    const stores = await Store.find({ merchantId: { $in: merchants.map(merchant => merchant._id) }, status: 'published' }).select('merchantId').session(session).lean();
    const published = new Set(stores.map(store => store.merchantId.toString()));
    const productsById = new Map(products.map(product => [product._id.toString(), product]));
    const variantsById = new Map(variants.map(variant => [variant._id.toString(), variant]));
    const allocations: {
        merchantId: Types.ObjectId; currency: string; productId: Types.ObjectId; category: string;
        variantId: Types.ObjectId; warehouseId: Types.ObjectId; sku: string; name: string; unitPriceMinor: number; quantity: number;
    }[] = [];
    for (const inputLine of records) {
        const variant = variantsById.get(inputLine.variantId);
        const product = variant && productsById.get(variant.productId.toString());
        if (!variant || !product || !variant.merchantId.equals(product.merchantId) || !published.has(variant.merchantId.toString())) throw unavailable();
        const stock = await Balance.findOne({
            merchantId: variant.merchantId, variantId: variant._id, available: { $gte: inputLine.quantity },
            ...(inputLine.warehouseId && { warehouseId: inputLine.warehouseId }),
        }).sort({ available: -1, _id: 1 }).select('warehouseId').session(session).lean();
        if (!stock) throw unavailable();
        allocations.push({
            merchantId: variant.merchantId, currency: variant.currency, productId: product._id,
            category: product.category,
            variantId: variant._id, warehouseId: stock.warehouseId, sku: variant.sku,
            name: z.string().parse(product.details.name), unitPriceMinor: variant.priceMinor, quantity: inputLine.quantity,
        });
    }
    const groups = new Map<string, typeof allocations>();
    for (const item of allocations) {
        const group = item.merchantId.toString() + ':' + item.currency;
        const groupItems = groups.get(group) ?? [];
        groupItems.push(item);
        groups.set(group, groupItems);
    }
    return groups;
}

async function priceCheckout(input: z.infer<typeof quoteSchema>, records: ReturnType<typeof normalizeLines>, promotions: boolean, session: ClientSession) {
    const groups = await allocateCheckout(input, records, session);
    const now = new Date();
    let couponApplied = false;
    const priced = [];
    for (const items of groups.values()) {
        const { merchantId, currency } = items[0];
        const code = merchantId.equals(input.coupon?.merchantId ?? '') ? input.coupon?.code : undefined;
        const campaign = promotions ? await chooseCampaign(merchantId, input.marketplace, currency, items, code, now, session) : undefined;
        if (code && campaign?.code === code) couponApplied = true;
        const subtotalMinor = items.reduce((total, item) => total + item.unitPriceMinor * item.quantity, 0);
        const discountMinor = campaign?.amount ?? 0;
        priced.push({ merchantId, currency, subtotalMinor, discountMinor, totalMinor: subtotalMinor - discountMinor, campaign, items });
    }
    if (input.coupon && !couponApplied) throw couponUnavailable();
    if (promotions && input.paymentMethod === 'online' && (new Set(priced.map(group => group.currency)).size !== 1 || priced.every(group => group.totalMinor === 0))) {
        throw new ApiError(400, 'CHECKOUT_AMOUNT', 'Online checkout requires a positive total in one currency.');
    }
    return priced;
}

function checkoutQuote(input: z.infer<typeof quoteSchema>, records: ReturnType<typeof normalizeLines>, priced: Awaited<ReturnType<typeof priceCheckout>>, key: Buffer) {
    const groups = priced.map(({ merchantId, currency, subtotalMinor, discountMinor, totalMinor, campaign, items }) => ({
        merchantId, currency, subtotalMinor, discountMinor, totalMinor, promotionId: campaign?.id,
        lines: items.map((line, index) => ({ variantId: line.variantId, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor, discountMinor: campaign?.discounts[index] ?? 0 })),
    }));
    const payload = { marketplace: input.marketplace, paymentMethod: input.paymentMethod, coupon: input.coupon, lines: records, groups };
    const quoteId = createHmac('sha256', key).update('promotion-quote:v1\0').update(JSON.stringify(payload)).digest('hex');
    return { quoteId, groups };
}

export async function quoteOrder(raw: unknown, key: Buffer) {
    const input = quoteSchema.parse(raw);
    const records = normalizeLines(input.lines);
    return retryUnique(async session => checkoutQuote(input, records, await priceCheckout(input, records, true, session), key));
}

export async function ingestOrder(raw: unknown, key: Buffer, publish: PublishMerchantEvent, promotionsReady: () => boolean) {
    const input = intakeSchema.parse(raw);
    const records = normalizeLines(input.lines);
    // Keep the original field order for fingerprints already recorded by existing storefront clients.
    const fingerprint = createHmac('sha256', key).update(JSON.stringify({
        marketplace: input.marketplace, externalOrderId: input.externalOrderId, paymentMethod: input.paymentMethod,
        recipient: input.recipient, providerOrderId: input.providerOrderId, lines: records, coupon: input.coupon, quoteId: input.quoteId,
    })).digest('hex');
    const receiptSelector = { marketplace: input.marketplace, externalOrderId: input.externalOrderId };
    const cipher = privateOnboardingStorage(key);
    return retryUnique(async session => {
        const previous = await OrderIngestion.findOne(receiptSelector).select('+fingerprint').session(session).lean();
        if (previous) {
            if (previous.fingerprint !== fingerprint) throw new ApiError(409, 'ORDER_REFERENCE_IN_USE', 'This checkout reference already belongs to a different order.');
            return { orderIds: previous.sellerOrderIds, replay: true };
        }
        if (input.quoteId && !promotionsReady()) throw new ApiError(503, 'PROMOTIONS_UNAVAILABLE', 'Promotion services are temporarily unavailable.');
        const priced = await priceCheckout(input, records, Boolean(input.quoteId), session);
        if (input.quoteId && input.quoteId !== checkoutQuote(input, records, priced, key).quoteId) {
            throw new ApiError(409, 'CHECKOUT_PRICE_CHANGED', 'Checkout pricing changed. Request a fresh quote.');
        }
        const orderIds: Types.ObjectId[] = [];
        if (input.providerOrderId && new Set(priced.map(group => group.currency)).size !== 1) {
            throw new ApiError(400, 'CHECKOUT_CURRENCY', 'A provider checkout must use one currency.');
        }
        const expiresAt = new Date(Date.now() + holdDuration);
        for (const { merchantId, currency, subtotalMinor, discountMinor, totalMinor, items, campaign } of priced) {
            const lines = items.map((item, index) => ({
                ...item, reservationRef: digest(input.marketplace + ':' + input.externalOrderId + ':' + item.variantId.toString()),
                ...(campaign && { discountMinor: campaign.discounts[index] }),
            }));
            for (const line of lines) {
                await reserveStock({ merchantId, variantId: line.variantId, warehouseId: line.warehouseId, reference: line.reservationRef, quantity: line.quantity, expiresAt }, session);
                await publish(merchantId, 'inventory.updated', line.variantId, session);
            }
            if (campaign) await redeemCampaign(campaign.id, merchantId, discountMinor, session);
            const [order] = await SellerOrder.create([{
                ...receiptSelector, merchantId, currency, totalMinor, lines, paymentMethod: input.paymentMethod,
                ...(campaign && { subtotalMinor, discountMinor, promotion: { id: campaign.id, name: campaign.name, code: campaign.code } }),
                payment: input.paymentMethod === 'cod' ? 'due-on-delivery' : 'pending',
                reservationExpiresAt: expiresAt,
                recipientCipher: cipher.seal(merchantId.toString() + ':' + input.marketplace + ':' + input.externalOrderId, input.recipient),
                history: [{ state: 'awaiting-acceptance', at: new Date() }],
            }], { session });
            orderIds.push(order._id);
            await publish(merchantId, 'order.created', order._id, session);
        }
        if (input.providerOrderId) {
            try {
                await CheckoutPayment.create([{
                    providerOrderId: input.providerOrderId, orderIds, currency: priced[0].currency,
                    amountMinor: priced.reduce((total, group) => total + group.totalMinor, 0),
                }], { session });
            } catch (error) {
                if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
                    throw new ApiError(409, 'PROVIDER_REFERENCE_IN_USE', 'This provider order is already linked to a checkout.');
                }
                throw error;
            }
        }
        await OrderIngestion.create([{ ...receiptSelector, fingerprint, sellerOrderIds: orderIds }], { session });
        return { orderIds, replay: false };
    });
}

export const orderAction = z.discriminatedUnion('action', [
    z.object({ id: objectId, revision: z.number().int().min(1), action: z.literal('accept') }).strict(),
    z.object({ id: objectId, revision: z.number().int().min(1), action: z.literal('pack'), invoiceReference: z.string().trim().max(100).optional() }).strict(),
    z.object({ id: objectId, revision: z.number().int().min(1), action: z.literal('cancel'), reason: z.string().trim().min(3).max(400) }).strict(),
]);

export async function applySellerOrderAction(
    merchantId: Types.ObjectId, actor: Types.ObjectId, input: z.infer<typeof orderAction>, session: ClientSession, publish: PublishMerchantEvent,
) {
    const order = await SellerOrder.findOne({ merchantId, _id: input.id, revision: input.revision }).session(session);
    if (!order) throw orderChanged();
    const now = new Date();
    switch (input.action) {
        case 'accept':
            if (order.fulfillment !== 'awaiting-acceptance') throw orderChanged();
            if (order.paymentMethod === 'online' && order.payment !== 'paid') {
                throw new ApiError(409, 'PAYMENT_REQUIRED', 'The online payment must be verified before acceptance.');
            }
            for (const line of order.lines) {
                await finalizeReservation(merchantId, line.reservationRef, 'committed', session);
                await publish(merchantId, 'inventory.updated', line.variantId, session);
            }
            order.fulfillment = 'accepted';
            break;
        case 'pack':
            if (order.fulfillment !== 'accepted') throw orderChanged();
            order.invoiceReference = input.invoiceReference || undefined;
            order.fulfillment = 'packed';
            break;
        case 'cancel':
            if (!['awaiting-acceptance', 'accepted', 'packed'].includes(order.fulfillment)) throw orderChanged();
            if (order.payment === 'paid') throw new ApiError(409, 'REFUND_REQUIRED', 'Paid orders require an authorized refund before cancellation.');
            if (await Shipment.exists({ merchantId, orderId: order._id }).session(session)) {
                throw new ApiError(409, 'SHIPMENT_EXISTS', 'Orders with shipment records require a fulfillment return.');
            }
            for (const line of order.lines) {
                const hold = await Reservation.findOne({ merchantId, reference: line.reservationRef }).select('status').session(session).lean();
                if (hold?.status === 'committed') await reverseCommittedReservation(merchantId, line.reservationRef, session);
                else if (hold?.status === 'held') await finalizeReservation(merchantId, line.reservationRef, 'released', session);
                await publish(merchantId, 'inventory.updated', line.variantId, session);
            }
            order.fulfillment = 'cancelled';
            break;
    }
    order.revision += 1;
    order.history.push({ state: order.fulfillment, at: now, actor, ...('reason' in input && { reason: input.reason }) });
    await order.save({ session });
    await publish(merchantId, 'dashboard.refresh', order._id, session);
}
