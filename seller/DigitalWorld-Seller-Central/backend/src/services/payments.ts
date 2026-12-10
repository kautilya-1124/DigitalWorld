import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { SellerOrder } from '../models/order.js';
import { CheckoutPayment, PaymentWebhook, ProviderRefund } from '../models/payment.js';
import type { PublishMerchantEvent } from './events.js';
import { retryUnique } from './inventory.js';
import { reverseFullRefund } from './settlement-ledger.js';
import { OrderReturn } from '../models/returns.js';

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{3,127}$/);
const units = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const timestamp = z.number().int().min(1).max(4_102_444_800);
const envelope = z.object({ event: z.string().min(2).max(80), account_id: id, payload: z.record(z.string(), z.unknown()) });
const paymentEntity = z.object({ payment: z.object({ entity: z.object({
    id, order_id: id, amount: units, currency: z.string().regex(/^[A-Z]{3}$/),
    status: z.enum(['authorized', 'captured', 'failed']), created_at: timestamp,
}) }) });
const refundEntity = z.object({ refund: z.object({ entity: z.object({
    id, payment_id: id, amount: units, status: z.literal('processed'), created_at: timestamp,
}) }) });

type Outcome = { state: 'applied' | 'ignored' | 'unmatched' | 'conflict'; issue?: string };
const refused = (issue: string): Outcome => ({ state: 'conflict', issue });

export function authenticateWebhook(bytes: Buffer, signature: string, secret: string) {
    if (!/^[a-f\d]{64}$/i.test(signature)) throw new ApiError(401, 'INVALID_SIGNATURE', 'Payment signature could not be verified.');
    const calculated = createHmac('sha256', secret).update(bytes).digest();
    if (!timingSafeEqual(calculated, Buffer.from(signature, 'hex'))) throw new ApiError(401, 'INVALID_SIGNATURE', 'Payment signature could not be verified.');
}

async function applyPayment(raw: unknown, type: string, session: ClientSession, publish: PublishMerchantEvent): Promise<Outcome> {
    const { payment: { entity } } = paymentEntity.parse(raw);
    if ('payment.' + entity.status !== type) return refused('Event and provider payment status disagree');
    const payment = await CheckoutPayment.findOne({ providerOrderId: entity.order_id }).session(session);
    if (!payment) return { state: 'unmatched', issue: 'Provider order is not linked to a storefront checkout' };
    if (payment.amountMinor !== entity.amount || payment.currency !== entity.currency) return refused('Provider amount or currency differs from the linked checkout');
    if (payment.status === 'captured' || payment.status === 'refunded') {
        return entity.status === 'captured' && payment.capturedPaymentId !== entity.id
            ? refused('Checkout already has a different captured payment') : { state: 'ignored' };
    }
    if (entity.status !== 'captured') {
        if (entity.status === 'failed' && payment.status === 'authorized') return { state: 'ignored' };
        payment.status = entity.status;
        await payment.save({ session });
        return { state: 'applied' };
    }
    const prior = await CheckoutPayment.exists({ capturedPaymentId: entity.id, _id: { $ne: payment._id } }).session(session);
    if (prior) return refused('Payment identifier is already assigned to another checkout');
    const orders = await SellerOrder.find({ _id: { $in: payment.orderIds }, paymentMethod: 'online' }).session(session);
    if (orders.length !== payment.orderIds.length) return refused('One or more seller orders could not be reconciled');
    const now = new Date();
    payment.capturedPaymentId = entity.id;
    payment.capturedAt = now;
    payment.status = 'captured';
    payment.requiresReview = orders.some(order => order.fulfillment === 'cancelled' || order.reservationExpiresAt <= now);
    await payment.save({ session });
    for (const order of orders) {
        order.payment = 'paid';
        order.revision += 1;
        await order.save({ session });
        await publish(order.merchantId, 'payment.updated', order._id, session);
    }
    return { state: 'applied' };
}

async function applyRefund(raw: unknown, session: ClientSession, publish: PublishMerchantEvent): Promise<Outcome> {
    const { refund: { entity } } = refundEntity.parse(raw);
    const payment = await CheckoutPayment.findOne({ capturedPaymentId: entity.payment_id }).session(session);
    if (!payment) return { state: 'unmatched', issue: 'Refund arrived before its linked capture' };
    const previous = await ProviderRefund.findOne({ providerRefundId: entity.id }).session(session).lean();
    if (previous) return previous.paymentId.equals(payment._id) && previous.amountMinor === entity.amount
        ? { state: 'ignored' } : refused('Refund identifier has conflicting payment or amount');
    if (payment.refundedMinor + entity.amount > payment.amountMinor) return refused('Refund total exceeds the captured amount');
    await ProviderRefund.create([{
        providerRefundId: entity.id, paymentId: payment._id, amountMinor: entity.amount, currency: payment.currency,
        occurredAt: new Date(entity.created_at * 1000),
    }], { session });
    payment.refundedMinor += entity.amount;
    payment.requiresReview = true;
    if (payment.refundedMinor === payment.amountMinor) payment.status = 'refunded';
    await payment.save({ session });
    if (payment.status === 'refunded') await reverseFullRefund(payment._id, session);
    if (payment.status === 'refunded') {
        await OrderReturn.updateMany({ orderId: { $in: payment.orderIds }, state: 'received' }, { $set: { state: 'refunded' } }, { session });
    }
    for (const order of await SellerOrder.find({ _id: { $in: payment.orderIds } }).session(session)) {
        if (payment.status === 'refunded') {
            order.payment = 'refunded';
            order.revision += 1;
            await order.save({ session });
        }
        await publish(order.merchantId, 'payment.updated', order._id, session);
    }
    return { state: 'applied' };
}

export async function receivePaymentWebhook(bytes: Buffer, eventId: string, allowedAccount: string, publish: PublishMerchantEvent) {
    let body: unknown;
    try { body = JSON.parse(bytes.toString('utf8')); }
    catch { throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
    const event = envelope.parse(body);
    if (event.account_id !== allowedAccount) throw new ApiError(403, 'ACCOUNT_FORBIDDEN', 'Payment account is not allowed.');
    const providerEventId = id.parse(eventId);
    const bodyDigest = createHash('sha256').update(bytes).digest('hex');
    const recognized = ['payment.authorized', 'payment.captured', 'payment.failed', 'refund.processed'];
    return retryUnique(async session => {
        const existing = await PaymentWebhook.findOne({ $or: [{ providerEventId }, { bodyDigest }] }).session(session);
        if (existing && existing.bodyDigest !== bodyDigest) return refused('Payment event ID has a different signed payload');
        if (existing?.state === 'applied' || existing?.state === 'ignored') return { state: 'ignored' } as const;
        if (existing?.state === 'conflict') return refused(existing.issue ?? 'Payment event requires reconciliation');
        const parsedPayment = paymentEntity.safeParse(event.payload);
        const parsedRefund = refundEntity.safeParse(event.payload);
        const record = existing ?? new PaymentWebhook({
            providerEventId, bodyDigest, type: event.event,
            providerOrderId: parsedPayment.data?.payment.entity.order_id,
            paymentId: parsedPayment.data?.payment.entity.id ?? parsedRefund.data?.refund.entity.payment_id,
        });
        let result: Outcome = { state: 'ignored' };
        if (event.event === 'refund.processed') result = await applyRefund(event.payload, session, publish);
        else if (recognized.includes(event.event)) result = await applyPayment(event.payload, event.event, session, publish);
        record.set({ ...result, processedAt: new Date() });
        await record.save({ session });
        return result;
    });
}
