import { Router, raw } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, requireAdmin, requireMerchant } from '../middleware/identity.js';
import { SellerOrder } from '../models/order.js';
import { CheckoutPayment, PaymentWebhook } from '../models/payment.js';
import { objectId } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { authenticateWebhook, receivePaymentWebhook } from '../services/payments.js';

export function createRazorpayWebhook(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    router.post('/', raw({ type: 'application/json', limit: '256kb', inflate: false }), async (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!ready() || !env.RAZORPAY_WEBHOOK_SECRET || !env.RAZORPAY_ACCOUNT_ID) {
            throw new ApiError(503, 'WEBHOOK_UNAVAILABLE', 'Razorpay webhook intake is unavailable.');
        }
        if (!Buffer.isBuffer(req.body)) throw new ApiError(415, 'JSON_REQUIRED', 'Send an application/json body.');
        authenticateWebhook(req.body, req.get('x-razorpay-signature') ?? '', env.RAZORPAY_WEBHOOK_SECRET);
        const outcome = await receivePaymentWebhook(req.body, req.get('x-razorpay-event-id') ?? '', env.RAZORPAY_ACCOUNT_ID, publish);
        if (outcome.state === 'unmatched' || outcome.state === 'conflict') {
            throw new ApiError(409, 'PAYMENT_RECONCILIATION', 'Payment event requires reconciliation.');
        }
        res.status(204).end();
    });
    return router;
}

export function createPaymentsRouter(env: Env, ready: () => boolean) {
    const router = Router();
    const merchantPath = '/merchants/:merchantId/payments';
    const adminPath = '/admin/payments/reconciliation';
    const query = z.object({ before: objectId.optional() }).strict();
    router.use([merchantPath, adminPath], (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'PAYMENTS_UNAVAILABLE', 'Payment history is temporarily unavailable.'));
        next();
    });
    router.get(merchantPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId), ['owner', 'manager']);
        const { before } = query.parse(req.query);
        const orders = await SellerOrder.find({ merchantId: merchant._id, ...(before && { _id: { $lt: before } }) })
            .select('externalOrderId payment totalMinor currency createdAt').sort({ _id: -1 }).limit(26).lean();
        const page = orders.slice(0, 25);
        const payments = await CheckoutPayment.find({ orderIds: { $in: page.map(row => row._id) } })
            .select('orderIds capturedPaymentId status requiresReview').lean();
        const byOrder = new Map(payments.flatMap(row => row.orderIds.map(order => [order.toString(), row] as const)));
        res.json({
            items: page.map(row => {
                const record = byOrder.get(row._id.toString());
                return { ...row, providerStatus: record?.status, reference: record?.capturedPaymentId, requiresReview: record?.requiresReview ?? false };
            }),
            next: orders.length > 25 ? orders[24]._id : null,
            webhookConfigured: Boolean(env.RAZORPAY_WEBHOOK_SECRET && env.RAZORPAY_ACCOUNT_ID),
        });
    });
    router.get(adminPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const { before } = query.parse(req.query);
        const rows = await PaymentWebhook.find({
            state: { $in: ['unmatched', 'conflict'] }, ...(before && { _id: { $lt: before } }),
        }).select('providerEventId providerOrderId paymentId type state issue processedAt').sort({ _id: -1 }).limit(26).lean();
        res.json({ items: rows.slice(0, 25), next: rows.length > 25 ? rows[24]._id : null });
    });
    return router;
}
