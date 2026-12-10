import type { ClientSession, Types } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { digest } from '../middleware/identity.js';
import { SellerOrder } from '../models/order.js';
import { CheckoutPayment } from '../models/payment.js';
import { SettlementEntry, SettlementPolicy } from '../models/settlement.js';
import { RefundAllocation } from '../models/returns.js';
import { currencies, objectId } from './catalog.js';
import { retryUnique } from './inventory.js';
import { calculateSettlement } from './settlement.js';

const minor = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const settlementInput = z.object({
    policyId: objectId.transform(value => value.toLowerCase()),
    transactionFeeMinor: minor,
    shippingDeductionMinor: minor,
    deductionReference: z.string().trim().min(2).max(160).optional(),
}).strict().refine(input => Boolean(input.deductionReference) === Boolean(input.transactionFeeMinor || input.shippingDeductionMinor));

export async function postOrderEarnings(orderId: string, input: z.infer<typeof settlementInput>, actor: Types.ObjectId) {
    const fingerprint = digest(JSON.stringify(input));
    return retryUnique(async session => {
        const previous = await SettlementEntry.findOne({ orderId, kind: 'earning' }).select('fingerprint').session(session).lean();
        if (previous) {
            if (previous.fingerprint !== fingerprint) throw new ApiError(409, 'SETTLEMENT_ALREADY_POSTED', 'This order already has a different ledger entry.');
            return { id: previous._id, replay: true };
        }
        const order = await SellerOrder.findById(orderId).session(session).lean();
        if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        const policy = await SettlementPolicy.findOne({ _id: input.policyId, marketplace: order.marketplace }).session(session);
        if (!policy) throw new ApiError(404, 'POLICY_NOT_FOUND', 'Commission policy not found for this marketplace.');
        if (order.payment !== 'paid' || order.fulfillment === 'cancelled' || order.fulfillment === 'return-to-origin') {
            throw new ApiError(409, 'SETTLEMENT_REVIEW', 'The order is not eligible for an earnings entry.');
        }
        const lines = order.lines.map(line => {
            if (!line.category) throw new ApiError(409, 'SETTLEMENT_REVIEW', 'The order is missing a historical category snapshot.');
            return { category: line.category, grossMinor: line.quantity * line.unitPriceMinor - (line.discountMinor ?? 0) };
        });
        const amounts = calculateSettlement({
            currency: currencies.parse(order.currency), lines,
            transactionFeeMinor: input.transactionFeeMinor, shippingDeductionMinor: input.shippingDeductionMinor,
            policy: {
                marketplaceBps: policy.marketplaceBps,
                categoryBps: Object.fromEntries(policy.categoryBps ?? []),
                merchantBps: policy.merchantBps?.get(order.merchantId.toString()),
            },
        });
        if (amounts.grossMinor !== order.totalMinor) throw new ApiError(409, 'SETTLEMENT_REVIEW', 'The order amount needs reconciliation.');
        // Write the payment to serialize posting with a concurrent refund.
        const payment = await CheckoutPayment.findOneAndUpdate({
            orderIds: order._id, currency: order.currency, status: 'captured', refundedMinor: 0, requiresReview: { $ne: true },
        }, { $inc: { settlementRevision: 1 } }, { session });
        if (!payment) throw new ApiError(409, 'SETTLEMENT_REVIEW', 'A fully reconciled capture is required.');
        const [entry] = await SettlementEntry.create([{
            ...amounts, orderId: order._id, merchantId: order.merchantId, paymentId: payment._id,
            policyId: policy._id, policyVersion: policy.version, kind: 'earning', fingerprint,
            deductionReference: input.deductionReference, createdBy: actor,
        }], { session });
        return { id: entry._id, replay: false };
    });
}

export async function reverseFullRefund(paymentId: Types.ObjectId, session: ClientSession) {
    const entries = await SettlementEntry.find({ paymentId, kind: 'earning' }).session(session).lean();
    if (!entries.length) return;
    const allocated = await RefundAllocation.find({ paymentId }).select('orderId amountMinor commissionCreditMinor').session(session).lean();
    const totals = new Map<string, { amount: number; commission: number }>();
    for (const row of allocated) {
        const key = row.orderId.toString();
        const current = totals.get(key) ?? { amount: 0, commission: 0 };
        totals.set(key, { amount: current.amount + row.amountMinor, commission: current.commission + row.commissionCreditMinor });
    }
    const reversals = entries.flatMap(entry => {
        const prior = totals.get(entry.orderId.toString());
        const grossMinor = -entry.grossMinor + (prior?.amount ?? 0);
        const commissionMinor = -entry.commissionMinor + (prior?.commission ?? 0);
        return grossMinor === 0 ? [] : [{
            orderId: entry.orderId, merchantId: entry.merchantId, paymentId,
            policyId: entry.policyId, policyVersion: entry.policyVersion, kind: 'full-refund', currency: entry.currency,
            grossMinor, commissionMinor,
            transactionFeeMinor: 0, shippingDeductionMinor: 0, netMinor: grossMinor - commissionMinor,
        }];
    });
    if (reversals.length) await SettlementEntry.insertMany(reversals, { session });
}
