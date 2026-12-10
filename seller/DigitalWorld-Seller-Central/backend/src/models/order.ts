import { Schema, model } from 'mongoose';

export const fulfillmentStates = ['awaiting-acceptance', 'accepted', 'packed', 'shipped', 'delivered', 'cancelled', 'return-to-origin'] as const;
export const paymentStates = ['pending', 'due-on-delivery', 'paid', 'failed', 'refunded'] as const;

const line = new Schema({
    productId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    category: String,
    quantity: { type: Number, required: true },
    unitPriceMinor: { type: Number, required: true },
    discountMinor: Number,
    reservationRef: { type: String, required: true },
}, { _id: false });

const milestone = new Schema({
    state: { type: String, enum: fulfillmentStates, required: true },
    at: { type: Date, required: true },
    actor: Schema.Types.ObjectId,
    reason: String,
}, { _id: false });

const sellerOrder = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    marketplace: { type: String, enum: ['DIGITALWORLD', 'FASHIONWORLD'], required: true },
    externalOrderId: { type: String, required: true },
    currency: { type: String, required: true },
    totalMinor: { type: Number, required: true },
    subtotalMinor: Number,
    discountMinor: Number,
    promotion: new Schema({ id: Schema.Types.ObjectId, name: String, code: String }, { _id: false }),
    lines: { type: [line], required: true },
    recipientCipher: { type: String, select: false },
    fulfillment: { type: String, enum: fulfillmentStates, required: true, default: 'awaiting-acceptance' },
    payment: { type: String, enum: paymentStates, required: true },
    paymentMethod: { type: String, enum: ['online', 'cod'], required: true },
    history: { type: [milestone], required: true },
    revision: { type: Number, required: true, default: 1 },
    invoiceReference: String,
    reservationExpiresAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });

sellerOrder.index({ marketplace: 1, externalOrderId: 1, merchantId: 1, currency: 1 }, { unique: true });
sellerOrder.index({ merchantId: 1, _id: -1 });
sellerOrder.index({ merchantId: 1, createdAt: 1 });
sellerOrder.index({ merchantId: 1, fulfillment: 1, _id: -1 });
sellerOrder.index({ merchantId: 1, externalOrderId: 1 });

const orderIngestion = new Schema({
    marketplace: { type: String, required: true },
    externalOrderId: { type: String, required: true },
    fingerprint: { type: String, required: true, select: false },
    sellerOrderIds: { type: [Schema.Types.ObjectId], required: true },
}, { timestamps: true, versionKey: false });
orderIngestion.index({ marketplace: 1, externalOrderId: 1 }, { unique: true });

export const SellerOrder = model('SellerOrder', sellerOrder);
export const OrderIngestion = model('OrderIngestion', orderIngestion);
export const orderModels = [SellerOrder, OrderIngestion] as const;
