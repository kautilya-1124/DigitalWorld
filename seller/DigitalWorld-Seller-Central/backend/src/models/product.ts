import { Schema, model } from 'mongoose';
import type { ProductFields } from '../services/catalog.js';

const product = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true, ref: 'Merchant' },
    sku: { type: String, required: true },
    searchName: { type: String, required: true },
    marketplace: { type: String, required: true, enum: ['DIGITALWORLD', 'FASHIONWORLD'] },
    category: { type: String, required: true },
    brand: { type: String, required: false },
    priceMinor: { type: Number, required: true },
    currency: { type: String, required: true },
    status: { type: String, enum: ['draft', 'pending', 'approved', 'published', 'archived'], default: 'draft', required: true },
    revision: { type: Number, default: 1, required: true },
    rejection: String,
    details: { type: Schema.Types.Mixed, required: true },
    images: { type: [Schema.Types.ObjectId], default: [] },
}, { timestamps: true, versionKey: false });

product.index({ merchantId: 1, sku: 1 }, { unique: true });
product.index({ merchantId: 1, status: 1, _id: -1 });
product.index({ merchantId: 1, searchName: 1 });
product.index({ merchantId: 1, priceMinor: 1, _id: 1 });
product.index({ status: 1, _id: -1 });

const productImage = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    productId: { type: Schema.Types.ObjectId, required: true },
    mime: { type: String, enum: ['image/png', 'image/jpeg'], required: true },
    bytes: { type: Buffer, required: true },
}, { timestamps: true, versionKey: false });

productImage.index({ merchantId: 1, productId: 1 });
export const Product = model('SellerProduct', product);
export const ProductImage = model('SellerProductImage', productImage);
export const productModels = [Product, ProductImage] as const;

export function productRecord(details: ProductFields) {
    return {
        sku: details.sku,
        searchName: details.name.toLowerCase(),
        marketplace: details.marketplace,
        category: details.category,
        brand: details.brand,
        priceMinor: details.priceMinor,
        currency: details.currency,
        details,
    };
}
