import { Schema, model } from 'mongoose';

const orderReturn = new Schema({
    orderId: { type: Schema.Types.ObjectId, required: true, unique: true, immutable: true },
    merchantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    currency: { type: String, required: true, immutable: true },
    requestedMinor: { type: Number, required: true, immutable: true },
    allocatedMinor: { type: Number, required: true, default: 0 },
    reason: { type: String, required: true, immutable: true },
    state: { type: String, enum: ['requested', 'approved', 'rejected', 'received', 'refunded'], required: true, default: 'requested' },
    requestedBy: { type: Schema.Types.ObjectId, required: true, immutable: true },
    reviewedBy: Schema.Types.ObjectId,
    reviewedAt: Date,
    note: String,
    receivedBy: Schema.Types.ObjectId,
    receivedAt: Date,
}, { timestamps: true, versionKey: false });

const allocation = new Schema({
    refundId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    paymentId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    merchantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    currency: { type: String, required: true, immutable: true },
    amountMinor: { type: Number, required: true, immutable: true },
    commissionCreditMinor: { type: Number, required: true, immutable: true },
    policyVersion: { type: String, immutable: true },
    createdBy: { type: Schema.Types.ObjectId, required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
allocation.index({ refundId: 1, orderId: 1 }, { unique: true });
allocation.index({ paymentId: 1, orderId: 1 });
allocation.index({ merchantId: 1, _id: -1 });
allocation.index({ merchantId: 1, createdAt: 1 });

export const OrderReturn = model('SellerOrderReturn', orderReturn);
export const RefundAllocation = model('RefundAllocation', allocation);
export const returnModels = [OrderReturn, RefundAllocation] as const;
