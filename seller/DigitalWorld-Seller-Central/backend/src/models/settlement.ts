import { Schema, model } from 'mongoose';

const policy = new Schema({
    marketplace: { type: String, required: true, immutable: true },
    version: { type: String, required: true, immutable: true },
    marketplaceBps: { type: Number, required: true, immutable: true },
    categoryBps: { type: Map, of: Number, required: true, immutable: true },
    merchantBps: { type: Map, of: Number, required: true, immutable: true },
    createdBy: { type: Schema.Types.ObjectId, required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
policy.index({ marketplace: 1, version: 1 }, { unique: true });

const entry = new Schema({
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    merchantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    paymentId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    policyId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    policyVersion: { type: String, required: true, immutable: true },
    kind: { type: String, enum: ['earning', 'full-refund'], required: true, immutable: true },
    currency: { type: String, required: true, immutable: true },
    grossMinor: { type: Number, required: true, immutable: true },
    commissionMinor: { type: Number, required: true, immutable: true },
    transactionFeeMinor: { type: Number, required: true, immutable: true },
    shippingDeductionMinor: { type: Number, required: true, immutable: true },
    netMinor: { type: Number, required: true, immutable: true },
    fingerprint: { type: String, select: false, immutable: true },
    deductionReference: { type: String, immutable: true },
    createdBy: { type: Schema.Types.ObjectId, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
entry.index({ orderId: 1, kind: 1 }, { unique: true });
entry.index({ paymentId: 1, kind: 1 });
entry.index({ merchantId: 1, _id: -1 });
entry.index({ merchantId: 1, createdAt: 1 });

export const SettlementPolicy = model('SettlementPolicy', policy);
export const SettlementEntry = model('SettlementEntry', entry);
export const settlementModels = [SettlementPolicy, SettlementEntry] as const;
