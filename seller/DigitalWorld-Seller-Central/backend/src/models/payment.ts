import { Schema, model } from 'mongoose';

const payment = new Schema({
    provider: { type: String, enum: ['razorpay'], default: 'razorpay', required: true },
    providerOrderId: { type: String, required: true, unique: true },
    capturedPaymentId: { type: String, sparse: true, unique: true },
    orderIds: { type: [Schema.Types.ObjectId], required: true },
    amountMinor: { type: Number, required: true },
    refundedMinor: { type: Number, required: true, default: 0 },
    currency: { type: String, required: true },
    status: { type: String, enum: ['pending', 'authorized', 'failed', 'captured', 'refunded'], default: 'pending', required: true },
    capturedAt: Date,
    requiresReview: { type: Boolean, default: false },
    settlementRevision: { type: Number, default: 0 },
}, { timestamps: true, versionKey: false });
payment.index({ orderIds: 1 });
payment.index({ capturedAt: 1 });

const webhook = new Schema({
    providerEventId: { type: String, required: true, unique: true },
    bodyDigest: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    providerOrderId: String,
    paymentId: String,
    state: { type: String, enum: ['received', 'applied', 'ignored', 'unmatched', 'conflict'], required: true, default: 'received' },
    issue: String,
    processedAt: Date,
}, { timestamps: true, versionKey: false });
webhook.index({ state: 1, _id: -1 });

const refund = new Schema({
    providerRefundId: { type: String, required: true, unique: true },
    paymentId: { type: Schema.Types.ObjectId, required: true, ref: 'CheckoutPayment' },
    amountMinor: { type: Number, required: true },
    currency: { type: String, required: true },
    occurredAt: { type: Date, required: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
refund.index({ paymentId: 1, _id: -1 });

export const CheckoutPayment = model('CheckoutPayment', payment);
export const PaymentWebhook = model('PaymentWebhook', webhook);
export const ProviderRefund = model('ProviderRefund', refund);
export const paymentModels = [CheckoutPayment, PaymentWebhook, ProviderRefund] as const;
