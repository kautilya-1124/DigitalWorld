import { Schema, model } from 'mongoose';

const offer = new Schema({
    retailer: { type: String, required: true },
    url: { type: String, required: true },
    priceMinor: { type: Number, required: true },
}, { _id: false });

const observation = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    identity: { type: String, required: true },
    condition: { type: String, enum: ['new', 'refurbished'], required: true },
    currency: { type: String, required: true },
    observedAt: { type: Date, required: true },
    cacheUntil: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    offers: { type: [offer], required: true },
    lowestMinor: Number,
}, { versionKey: false });
observation.index({ merchantId: 1, variantId: 1, identity: 1, condition: 1, observedAt: -1 });
observation.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Deterministic IDs on these records coordinate requests across API instances.
const control = new Schema({
    _id: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    used: Number,
    leaseToken: String,
}, { versionKey: false });
control.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PriceObservation = model('PriceObservation', observation);
export const PriceSearchControl = model('PriceSearchControl', control);
export const priceComparisonModels = [PriceObservation, PriceSearchControl] as const;
