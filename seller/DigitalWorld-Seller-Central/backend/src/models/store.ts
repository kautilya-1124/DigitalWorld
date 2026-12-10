import { Schema, model } from 'mongoose';

const image = new Schema({
    mime: { type: String, enum: ['image/jpeg', 'image/png'], required: true },
    bytes: { type: Buffer, required: true },
}, { _id: false });

const store = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true, unique: true, ref: 'Merchant' },
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    publicEmail: { type: String, default: '' },
    shippingPolicy: { type: String, default: '' },
    returnPolicy: { type: String, default: '' },
    accent: { type: String, default: '#6840c7' },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', required: true },
    revision: { type: Number, default: 0, required: true },
    logo: { type: image, select: false },
    banner: { type: image, select: false },
    assets: { type: [String], default: [] },
}, { timestamps: true, versionKey: false });

const invitation = new Schema({
    merchantId: { type: Schema.Types.ObjectId, required: true, ref: 'Merchant' },
    email: { type: String, required: true },
    role: { type: String, enum: ['manager', 'staff'], required: true },
    tokenDigest: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });

invitation.index({ merchantId: 1, email: 1 }, { unique: true });
invitation.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Store = model('SellerStore', store);
export const StaffInvitation = model('StaffInvitation', invitation);
export const storeModels = [Store, StaffInvitation] as const;
