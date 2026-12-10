import { Schema, model } from 'mongoose';

export const shipmentStates = ['created', 'in-transit', 'delivered', 'failed', 'returning', 'returned'] as const;
const shipmentHistory = new Schema({
    status: { type: String, enum: shipmentStates, required: true },
    at: { type: Date, required: true },
    actor: Schema.Types.ObjectId,
    note: String,
}, { _id: false });

const shipment = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    orderId: { type: Schema.Types.ObjectId, required: true, ref: 'SellerOrder' },
    warehouseId: { type: Schema.Types.ObjectId, required: true, ref: 'SellerWarehouse' },
    courier: { type: String, required: true },
    trackingNumber: { type: String, required: true },
    status: { type: String, required: true, enum: shipmentStates, default: 'created' },
    source: { type: String, enum: ['manual', 'provider'], required: true, default: 'manual' },
    history: { type: [shipmentHistory], required: true },
    revision: { type: Number, default: 1, required: true },
}, { timestamps: true, versionKey: false });
shipment.index({ merchantId: 1, orderId: 1, warehouseId: 1 }, { unique: true });
shipment.index({ merchantId: 1, courier: 1, trackingNumber: 1 }, { unique: true });

const shippingMethod = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    rateMinor: { type: Number, required: true },
    currency: { type: String, required: true },
    active: { type: Boolean, required: true, default: true },
}, { timestamps: true, versionKey: false });
shippingMethod.index({ merchantId: 1, code: 1 }, { unique: true });

export const Shipment = model('SellerShipment', shipment);
export const ShippingMethod = model('SellerShippingMethod', shippingMethod);
export const shippingModels = [Shipment, ShippingMethod] as const;
