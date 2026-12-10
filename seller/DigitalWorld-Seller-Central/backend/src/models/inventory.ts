import { Schema, model } from 'mongoose';

const variant = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    productId: { type: Schema.Types.ObjectId, required: true, ref: 'SellerProduct' },
    sku: { type: String, required: true },
    barcode: String,
    size: String,
    color: String,
    storageGb: Number,
    ramGb: Number,
    priceMinor: { type: Number, min: 0, required: true },
    currency: { type: String, required: true },
    imageId: Schema.Types.ObjectId,
    revision: { type: Number, default: 1, required: true },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', required: true },
}, { timestamps: true, versionKey: false });
variant.index({ merchantId: 1, sku: 1 }, { unique: true });
variant.index({ merchantId: 1, productId: 1, _id: -1 });

const warehouse = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    address: {
        line: { type: String, required: true },
        city: { type: String, required: true },
        state: { type: String, required: true },
        postalCode: { type: String, required: true },
    },
}, { timestamps: true, versionKey: false });
warehouse.index({ merchantId: 1, code: 1 }, { unique: true });

const balance = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true, ref: 'ProductVariant' },
    warehouseId: { type: Schema.Types.ObjectId, required: true, ref: 'SellerWarehouse' },
    available: { type: Number, required: true, min: 0, default: 0 },
    reserved: { type: Number, required: true, min: 0, default: 0 },
    sold: { type: Number, required: true, min: 0, default: 0 },
    damaged: { type: Number, required: true, min: 0, default: 0 },
    lowThreshold: { type: Number, required: true, min: 0, default: 5 },
}, { timestamps: true, versionKey: false });
balance.index({ merchantId: 1, variantId: 1, warehouseId: 1 }, { unique: true });
balance.index({ merchantId: 1, warehouseId: 1, _id: -1 });
balance.index({ merchantId: 1, _id: -1 });

const adjustment = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    actor: Schema.Types.ObjectId,
    key: { type: String, required: true },
    fingerprint: { type: String, required: true, select: false },
    action: { type: String, required: true },
    quantity: { type: Number, required: true },
    note: String,
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
adjustment.index({ merchantId: 1, key: 1 }, { unique: true });
adjustment.index({ merchantId: 1, _id: -1 });

const reservation = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    reference: { type: String, required: true },
    quantity: { type: Number, min: 1, required: true },
    status: { type: String, enum: ['held', 'committed', 'released', 'expired', 'reversed'], required: true, default: 'held' },
    expiresAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });
reservation.index({ merchantId: 1, reference: 1 }, { unique: true });
reservation.index({ status: 1, expiresAt: 1 });

export const Variant = model('ProductVariant', variant);
export const Warehouse = model('SellerWarehouse', warehouse);
export const Balance = model('InventoryBalance', balance);
export const Adjustment = model('InventoryAdjustment', adjustment);
export const Reservation = model('InventoryReservation', reservation);
export const inventoryModels = [Variant, Warehouse, Balance, Adjustment, Reservation] as const;
