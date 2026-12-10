import { Schema, model } from 'mongoose';

export const disputeStates = ['open', 'in-review', 'resolved'] as const;
export const disputeKinds = ['fulfillment', 'return', 'payment', 'other'] as const;
export const disputeOutcomes = ['merchant-favor', 'customer-favor', 'closed-without-action'] as const;

const dispute = new Schema({
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true, unique: true },
    merchantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    kind: { type: String, enum: disputeKinds, required: true, immutable: true },
    state: { type: String, enum: disputeStates, default: 'open', required: true },
    outcome: { type: String, enum: disputeOutcomes },
    revision: { type: Number, required: true, default: 1 },
}, { timestamps: true, versionKey: false });
dispute.index({ state: 1, _id: -1 });

const setting = new Schema({
    _id: { type: String, required: true },
    enabled: { type: Boolean, required: true },
    revision: { type: Number, required: true },
}, { timestamps: true, versionKey: false });

export const SellerDispute = model('SellerDispute', dispute);
export const AdminSetting = model('AdminSetting', setting);
export const adminModels = [SellerDispute, AdminSetting] as const;
