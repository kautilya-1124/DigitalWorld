import { Schema, model } from 'mongoose';

export const adminAuditEvents = ['merchant_suspended', 'merchant_reactivated', 'platform_setting_changed',
    'dispute_opened', 'dispute_reviewed', 'dispute_resolved', 'kyc_decision', 'product_decision', 'commission_policy_created',
    'administrator_granted', 'kyc_review_accessed', 'kyc_document_accessed'] as const;

const person = new Schema({
    email: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    role: { type: String, enum: ['merchant', 'admin'], default: 'merchant', required: true },
    passwordHash: { type: String, select: false },
    credentialVersion: { type: Number, default: 0, required: true },
    verifiedAt: Date,
    verificationDigest: { type: String, select: false },
    verificationExpires: Date,
    resetDigest: { type: String, select: false },
    resetExpires: Date,
}, { timestamps: true, versionKey: false });

person.index({ verificationDigest: 1 }, { sparse: true, unique: true });
person.index({ resetDigest: 1 }, { sparse: true, unique: true });

const merchant = new Schema({
    name: { type: String, required: true },
    status: { type: String, enum: ['onboarding', 'approved', 'suspended'], default: 'onboarding', required: true },
    adminRevision: { type: Number, default: 0, required: true },
}, { timestamps: true, versionKey: false });

const membership = new Schema({
    userId: { type: Schema.Types.ObjectId, required: true, ref: 'SellerUser' },
    merchantId: { type: Schema.Types.ObjectId, required: true, ref: 'Merchant' },
    role: { type: String, enum: ['owner', 'manager', 'staff'], required: true },
}, { timestamps: true, versionKey: false });

membership.index({ userId: 1, merchantId: 1 }, { unique: true });

const session = new Schema({
    userId: { type: Schema.Types.ObjectId, required: true, ref: 'SellerUser', index: true },
    digest: { type: String, required: true, unique: true },
    credentialVersion: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
    rotatedAt: { type: Date, required: true },
    remember: { type: Boolean, required: true },
}, { timestamps: true, versionKey: false });

session.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const activity = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'SellerUser' },
    requestId: { type: String, required: true },
    event: {
        type: String,
        required: true,
        enum: [
            'registered', 'email_verified', 'login', 'login_denied', 'logout', 'session_rotated', 'password_reset', 'sessions_revoked',
            ...adminAuditEvents,
        ],
    },
    subject: String,
    decision: String,
    createdAt: { type: Date, default: Date.now, required: true },
}, { versionKey: false });

activity.index({ userId: 1, _id: -1 });
activity.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });

export const User = model('SellerUser', person);
export const Merchant = model('Merchant', merchant);
export const Membership = model('MerchantMembership', membership);
export const SellerSession = model('SellerSession', session);
export const AuthActivity = model('AuthActivity', activity);

export const identityModels = [User, Merchant, Membership, SellerSession, AuthActivity] as const;

export async function hasIndexes(collections: readonly {
    collection: { listIndexes: () => { toArray: () => Promise<import('mongoose').mongo.IndexDescriptionInfo[]> } };
    schema: Schema;
}[] = identityModels) {
    try {
        for (const collection of collections) {
            const existing = await collection.collection.listIndexes().toArray();
            for (const [keys, options] of collection.schema.indexes()) {
                if (!existing.some(index =>
                    JSON.stringify(index.key) === JSON.stringify(keys) &&
                    Boolean(index.unique) === Boolean(options.unique) &&
                    Boolean(index.sparse) === Boolean(options.sparse) &&
                    index.expireAfterSeconds === options.expireAfterSeconds
                )) return false;
            }
        }
        return true;
    } catch {
        return false;
    }
}
