import { Schema, model } from 'mongoose';

const reviewEvent = new Schema({
    status: { type: String, enum: ['submitted', 'approved', 'rejected'], required: true },
    actor: { type: Schema.Types.ObjectId, required: true },
    at: { type: Date, required: true },
    reason: String,
}, { _id: false });

const onboarding = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true, unique: true, ref: 'Merchant' },
    status: { type: String, enum: ['draft', 'submitted', 'approved', 'rejected'], default: 'draft', required: true },
    revision: { type: Number, default: 0, required: true },
    encryptedDraft: { type: String, required: true, select: false },
    encryptedDocuments: {
        type: Map,
        of: String,
        default: () => new Map(),
        select: false,
    },
    documentKinds: {
        type: [String],
        default: [],
    },
    acceptedTerms: {
        version: String,
        at: Date,
    },
    history: { type: [reviewEvent], default: [] },
}, { timestamps: true, versionKey: false });

onboarding.index({ status: 1, _id: 1 });
export const Onboarding = model('MerchantOnboarding', onboarding);
