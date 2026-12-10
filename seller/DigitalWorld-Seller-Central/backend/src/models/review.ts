import { Schema, model } from 'mongoose';

const review = new Schema({
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    productId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    merchantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    rating: { type: Number, required: true, min: 1, max: 5, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
review.index({ orderId: 1, productId: 1 }, { unique: true });
review.index({ merchantId: 1, productId: 1 });

export const ProductReview = model('ProductReview', review);
