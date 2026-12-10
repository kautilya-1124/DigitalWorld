import { z } from 'zod';
import type { Types } from 'mongoose';
import { ApiError } from '../middleware/errors.js';
import { SellerOrder } from '../models/order.js';
import { CheckoutPayment, ProviderRefund } from '../models/payment.js';
import { OrderReturn, RefundAllocation } from '../models/returns.js';
import { SettlementEntry } from '../models/settlement.js';
import { objectId } from './catalog.js';
import type { PublishMerchantEvent } from './events.js';
import { retryUnique } from './inventory.js';

export const refundAmount = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const allocationInput = z.object({
    orders: z.array(z.object({
        orderId: objectId.transform(value => value.toLowerCase()), amountMinor: refundAmount,
    }).strict()).min(1).max(50),
}).strict().refine(input => new Set(input.orders.map(row => row.orderId)).size === input.orders.length);
const conflict = (message: string) => new ApiError(409, 'REFUND_ALLOCATION_CONFLICT', message);

export async function allocateRefund(reference: string, input: z.infer<typeof allocationInput>, actor: Types.ObjectId, publish: PublishMerchantEvent) {
    return retryUnique(async session => {
        const refund = await ProviderRefund.findOne({ providerRefundId: reference }).session(session).lean();
        if (!refund) throw new ApiError(404, 'REFUND_NOT_FOUND', 'Verified provider refund not found.');
        const previous = await RefundAllocation.find({ refundId: refund._id }).session(session).lean();
        if (previous.length) {
            const amounts = new Map(previous.map(row => [row.orderId.toString(), row.amountMinor]));
            if (previous.length !== input.orders.length || input.orders.some(row => amounts.get(row.orderId) !== row.amountMinor)) {
                throw conflict('This provider refund already has a different allocation.');
            }
            return { replay: true };
        }
        if (input.orders.reduce((total, row) => total + BigInt(row.amountMinor), 0n) !== BigInt(refund.amountMinor)) {
            throw conflict('Allocations must sum to the verified refund amount.');
        }
        // Serialize allocations with provider refunds and settlement postings for this checkout.
        const payment = await CheckoutPayment.findOneAndUpdate({ _id: refund.paymentId, status: 'captured', currency: refund.currency },
            { $inc: { settlementRevision: 1 } }, { session });
        if (!payment) throw conflict('This checkout has already been fully refunded or requires reconciliation.');
        for (const row of input.orders) {
            if (!payment.orderIds.some(orderId => orderId.equals(row.orderId))) throw conflict('Every order must belong to the verified payment.');
            const order = await SellerOrder.findOne({ _id: row.orderId, currency: refund.currency, payment: 'paid' }).session(session);
            if (!order) throw conflict('A linked paid seller order is required.');
            const request = await OrderReturn.findOne({ orderId: order._id, merchantId: order.merchantId, state: 'received' }).session(session);
            if (!request) throw conflict('A received return is required for each order.');
            const totalMinor = request.allocatedMinor + row.amountMinor;
            if (totalMinor > request.requestedMinor || totalMinor > order.totalMinor) throw conflict('An allocation exceeds the approved return or order amount.');
            const earning = await SettlementEntry.findOne({ paymentId: payment._id, orderId: order._id, kind: 'earning' }).session(session).lean();
            // Round cumulative commission credit, then post only the increase for this refund.
            const credit = (amount: number) => earning && earning.grossMinor > 0
                ? Number((2n * BigInt(earning.commissionMinor) * BigInt(amount) + BigInt(earning.grossMinor)) / (2n * BigInt(earning.grossMinor))) : 0;
            await RefundAllocation.create([{
                refundId: refund._id, paymentId: payment._id, orderId: order._id, merchantId: order.merchantId,
                currency: refund.currency, amountMinor: row.amountMinor, commissionCreditMinor: credit(totalMinor) - credit(request.allocatedMinor),
                policyVersion: earning?.policyVersion, createdBy: actor,
            }], { session });
            request.allocatedMinor = totalMinor;
            if (totalMinor === request.requestedMinor) request.state = 'refunded';
            await request.save({ session });
            if (totalMinor === order.totalMinor) {
                order.payment = 'refunded';
                order.revision += 1;
                await order.save({ session });
            }
            await publish(order.merchantId, 'payment.updated', order._id, session);
        }
        return { replay: false };
    });
}
