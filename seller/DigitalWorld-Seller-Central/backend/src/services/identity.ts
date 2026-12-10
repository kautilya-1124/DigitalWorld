import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { digest, newToken } from '../middleware/identity.js';
import { AuthActivity, Merchant, Membership, SellerSession, User } from '../models/identity.js';

export const day = 24 * 60 * 60 * 1000;
const hashOptions = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (password: string) => argon2.hash(password, hashOptions);

let dummyHash: Promise<string> | undefined;
export async function checkPassword(hash: string | undefined, password: string) {
    const comparable = hash ?? await (dummyHash ??= hashPassword(randomBytes(32).toString('hex')));
    return await argon2.verify(comparable, password) && Boolean(hash);
}

type Event = 'registered' | 'email_verified' | 'login' | 'login_denied' | 'logout' | 'session_rotated' | 'password_reset' | 'sessions_revoked'
    | 'kyc_review_accessed' | 'kyc_document_accessed' | 'administrator_granted';

export async function recordActivity(event: Event, requestId: string, userId?: Types.ObjectId, session?: ClientSession) {
    await AuthActivity.create([{ event, requestId, userId }], { session });
}

export async function registerMerchant(input: { name: string; merchantName: string; email: string; password: string }, requestId: string) {
    const passwordHash = await hashPassword(input.password);
    const token = newToken();
    try {
        await mongoose.connection.transaction(async session => {
            const [user] = await User.create([{
                name: input.name, email: input.email, passwordHash,
                verificationDigest: digest(token), verificationExpires: new Date(Date.now() + day),
            }], { session });
            const [merchant] = await Merchant.create([{ name: input.merchantName }], { session });
            await Membership.create([{ userId: user._id, merchantId: merchant._id, role: 'owner' }], { session });
            await recordActivity('registered', requestId, user._id, session);
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return;
        throw error;
    }
    return token;
}

export async function registerGoogleMerchant(input: { name: string; email: string; merchantName: string }, requestId: string) {
    try {
        return await mongoose.connection.transaction(async session => {
            const [user] = await User.create([{ name: input.name, email: input.email, verifiedAt: new Date() }], { session });
            const [merchant] = await Merchant.create([{ name: input.merchantName }], { session });
            await Membership.create([{ userId: user._id, merchantId: merchant._id, role: 'owner' }], { session });
            await recordActivity('registered', requestId, user._id, session);
            return user;
        });
    } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
            throw new Error('ACCOUNT_EXISTS');
        }
        throw error;
    }
}

export async function issueLogin(user: { _id: Types.ObjectId; credentialVersion: number }, remember: boolean, requestId: string, previousDigest?: string) {
    const token = newToken();
    const expiresAt = new Date(Date.now() + (remember ? 30 * day : day / 2));
    await mongoose.connection.transaction(async session => {
        await SellerSession.create([{
            userId: user._id, credentialVersion: user.credentialVersion, digest: digest(token),
            expiresAt, remember, rotatedAt: new Date(),
        }], { session });
        if (previousDigest) await SellerSession.deleteOne({ digest: previousDigest }, { session });
        await recordActivity('login', requestId, user._id, session);
    });
    return { token, expiresAt };
}
