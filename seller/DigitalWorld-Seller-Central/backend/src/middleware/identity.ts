import { createHash, randomBytes } from 'node:crypto';
import { parse } from 'cookie';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { Types } from 'mongoose';
import type { Env } from '../config/env.js';
import { Merchant, Membership, SellerSession, User } from '../models/identity.js';
import { ApiError } from './errors.js';

export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const newToken = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const cookieName = (env: Env) => env.NODE_ENV === 'production' ? '__Host-seller-session' : 'seller-session';

function cookieOptions(env: Env): CookieOptions {
    return { path: '/', secure: env.NODE_ENV === 'production', httpOnly: true, sameSite: 'lax' };
}

export function setSessionCookie(res: Response, env: Env, token: string, remember: boolean, expiresAt: Date) {
    res.cookie(cookieName(env), token, { ...cookieOptions(env), ...(remember ? { expires: expiresAt } : {}) });
}

export function clearSessionCookie(res: Response, env: Env) {
    res.clearCookie(cookieName(env), cookieOptions(env));
}

export function readToken(req: Pick<Request, 'headers'>, env: Env) {
    const token = parse(req.headers.cookie ?? '')[cookieName(env)];
    return token && tokenPattern.test(token) ? token : undefined;
}

export async function authenticate(req: Pick<Request, 'headers'>, env: Env) {
    const token = readToken(req, env);
    const session = token && await SellerSession.findOne({ digest: digest(token), expiresAt: { $gt: new Date() } })
        .select('userId credentialVersion digest expiresAt rotatedAt remember').maxTimeMS(3000).lean();
    if (!session) throw new ApiError(401, 'AUTH_REQUIRED', 'Please sign in.');
    const user = await User.findOne({ _id: session.userId, verifiedAt: { $exists: true }, credentialVersion: session.credentialVersion })
        .select('name email role').maxTimeMS(3000).lean();
    if (!user) throw new ApiError(401, 'AUTH_REQUIRED', 'Please sign in.');
    return { session, user };
}

export const requireAdmin = (role: string) => {
    if (role !== 'admin') throw new ApiError(403, 'ADMIN_REQUIRED', 'Administrator access is required.');
};

export async function requireMerchant(userId: Types.ObjectId, merchantId: string, allowedRoles?: readonly string[]) {
    if (!/^[a-f\d]{24}$/i.test(merchantId)) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found.');
    const membership = await Membership.findOne({ userId, merchantId }).lean();
    const merchant = membership && await Merchant.findOne({ _id: membership.merchantId, status: { $ne: 'suspended' } }).lean();
    if (!membership || !merchant) throw new ApiError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found.');
    if (allowedRoles && !allowedRoles.includes(membership.role)) throw new ApiError(403, 'ROLE_REQUIRED', 'Your merchant role does not grant this permission.');
    return { membership, merchant };
}

export function browserWrites(env: Env): RequestHandler {
    return (req, _res, next) => {
        if (req.method === 'GET' || req.method === 'HEAD') return next();
        if (req.get('origin') !== env.FRONTEND_ORIGIN) {
            return next(new ApiError(403, 'ORIGIN_FORBIDDEN', 'Request origin is not allowed.'));
        }
        if (!req.is('application/json')) {
            return next(new ApiError(415, 'JSON_REQUIRED', 'Send an application/json body.'));
        }
        next();
    };
}
