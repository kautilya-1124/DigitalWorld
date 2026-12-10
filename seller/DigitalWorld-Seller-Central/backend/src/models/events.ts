import { Schema, model } from 'mongoose';

export const merchantEventTypes = [
    'order.created', 'product.review.updated', 'inventory.updated', 'product.price.updated', 'competitor.price.updated',
    'payment.updated', 'return.requested', 'message.received', 'inventory.low_stock',
    'merchant.verification.updated', 'dashboard.refresh',
] as const;
export type MerchantEventType = typeof merchantEventTypes[number];

const merchantEvent = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: merchantEventTypes, required: true },
    subjectId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, enum: [1], required: true, default: 1 },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
merchantEvent.index({ merchantId: 1, _id: -1 });
merchantEvent.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });

export const MerchantEvent = model('MerchantEvent', merchantEvent);
