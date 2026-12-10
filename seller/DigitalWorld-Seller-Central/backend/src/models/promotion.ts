import { Schema, model } from 'mongoose';

const promotion = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    marketplace: { type: String, required: true },
    currency: { type: String, required: true },
    name: { type: String, required: true },
    kind: { type: String, enum: ['percentage', 'fixed'], required: true },
    value: { type: Number, required: true },
    code: String,
    redemptionLimit: Number,
    minimumMinor: { type: Number, required: true },
    productId: Schema.Types.ObjectId,
    productSku: String,
    category: String,
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    enabled: { type: Boolean, required: true, default: false },
    uses: { type: Number, required: true, default: 0 },
    discountedMinor: { type: Schema.Types.Decimal128, required: true, default: '0' },
}, { timestamps: true, versionKey: false });

promotion.index({ merchantId: 1, _id: -1 });
promotion.index({ merchantId: 1, marketplace: 1, code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });
promotion.index({ merchantId: 1, marketplace: 1, currency: 1, enabled: 1, code: 1, endsAt: 1 });

export const Promotion = model('Promotion', promotion);
