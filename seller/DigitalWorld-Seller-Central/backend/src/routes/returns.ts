import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireAdmin, requireMerchant } from '../middleware/identity.js';
import { SellerOrder } from '../models/order.js';
import { OrderReturn, RefundAllocation } from '../models/returns.js';
import { CheckoutPayment, ProviderRefund } from '../models/payment.js';
import { objectId } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { allocateRefund, allocationInput, refundAmount } from '../services/returns.js';
import { retryUnique } from '../services/inventory.js';

const orderPath = '/merchants/:merchantId/orders/:orderId/return';
const allocationPath = '/admin/refunds/:refundId/allocate';
const unchanged = () => new ApiError(409, 'RETURN_STATE_CONFLICT', 'The requested return action is unavailable for this order.');
const selection = 'orderId currency requestedMinor allocatedMinor reason state note reviewedAt receivedAt createdAt';
const providerRefundId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{3,127}$/);

export function createReturnsRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    router.use([orderPath, allocationPath], (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'RETURNS_UNAVAILABLE', 'Return records are temporarily unavailable.'));
        next();
    }, browserWrites(env));

    async function scopedOrder(req: Request, write: boolean) {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId), write ? ['owner', 'manager'] : undefined);
        const order = await SellerOrder.findOne({ _id: objectId.parse(req.params.orderId), merchantId: merchant._id }).lean();
        if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        return { user, order, merchant };
    }
    router.get(orderPath, async (req, res) => {
        const { order, merchant } = await scopedOrder(req, false);
        const item = await OrderReturn.findOne({ orderId: order._id, merchantId: merchant._id }).select(selection).lean();
        res.json({ item, eligible: !item && order.payment === 'paid' && ['delivered', 'return-to-origin'].includes(order.fulfillment) });
    });
    router.post(orderPath, async (req, res) => {
        const { user, order, merchant } = await scopedOrder(req, true);
        const input = z.object({ amountMinor: refundAmount, reason: z.string().trim().min(5).max(400) }).strict().parse(req.body);
        if (input.amountMinor > order.totalMinor) throw unchanged();
        const id = await retryUnique(async session => {
            const eligible = await SellerOrder.findOneAndUpdate({
                _id: order._id, merchantId: merchant._id, payment: 'paid', fulfillment: { $in: ['delivered', 'return-to-origin'] },
            }, { $inc: { revision: 1 } }, { session });
            if (!eligible || await OrderReturn.exists({ orderId: order._id }).session(session)) throw unchanged();
            const [item] = await OrderReturn.create([{
                orderId: order._id, merchantId: merchant._id, currency: order.currency,
                requestedMinor: input.amountMinor, reason: input.reason, requestedBy: user._id,
            }], { session });
            await publish(merchant._id, 'return.requested', order._id, session);
            return item._id;
        });
        res.status(201).json({ id });
    });
    router.post(orderPath + '/review', async (req, res) => {
        const { user, order, merchant } = await scopedOrder(req, true);
        const input = z.object({ decision: z.enum(['approve', 'reject', 'receive']), note: z.string().trim().min(3).max(400) }).strict().parse(req.body);
        const receive = input.decision === 'receive';
        await retryUnique(async session => {
            const current = await SellerOrder.findOneAndUpdate({ _id: order._id, merchantId: merchant._id },
                { $inc: { revision: 1 } }, { session });
            if (!current) throw unchanged();
            const update = receive
                ? { state: current.payment === 'refunded' ? 'refunded' : 'received', receivedBy: user._id, receivedAt: new Date() }
                : { state: input.decision === 'approve' ? 'approved' : 'rejected', reviewedBy: user._id, reviewedAt: new Date() };
            const changed = await OrderReturn.updateOne({
                orderId: order._id, merchantId: merchant._id, state: receive ? 'approved' : 'requested',
            }, { $set: { ...update, note: input.note } }, { session });
            if (!changed.matchedCount) throw unchanged();
        });
        res.sendStatus(204);
    });
    router.get(allocationPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const refund = await ProviderRefund.findOne({ providerRefundId: providerRefundId.parse(req.params.refundId) }).lean();
        if (!refund) throw new ApiError(404, 'REFUND_NOT_FOUND', 'Verified provider refund not found.');
        const payment = await CheckoutPayment.findById(refund.paymentId).select('orderIds status').lean();
        if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Linked checkout payment not found.');
        const [allocations, cases] = await Promise.all([
            RefundAllocation.find({ refundId: refund._id }).select('orderId amountMinor').lean(),
            OrderReturn.find({ orderId: { $in: payment.orderIds }, state: 'received', currency: refund.currency })
                .select('orderId requestedMinor allocatedMinor').lean(),
        ]);
        res.json({
            currency: refund.currency, amountMinor: refund.amountMinor, allocations,
            status: allocations.length ? 'allocated' : payment.status === 'refunded' ? 'checkout-refunded' : 'unallocated',
            eligible: payment.status === 'captured' ? cases.map(item => ({
                orderId: item.orderId, remainingMinor: item.requestedMinor - item.allocatedMinor,
            })) : [],
        });
    });
    router.post(allocationPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const refundId = providerRefundId.parse(req.params.refundId);
        const result = await allocateRefund(refundId, allocationInput.parse(req.body), user._id, publish);
        res.status(result.replay ? 200 : 201).json(result);
    });
    return router;
}
