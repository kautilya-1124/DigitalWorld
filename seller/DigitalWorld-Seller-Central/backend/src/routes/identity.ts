import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { getAuth } from 'firebase-admin/auth';
import { getApp, initializeApp } from 'firebase-admin/app';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import {
    authenticate, browserWrites, clearSessionCookie, digest, newToken, readToken,
    requireAdmin, requireMerchant, setSessionCookie, tokenPattern,
} from '../middleware/identity.js';
import { AuthActivity, Merchant, Membership, SellerSession, User } from '../models/identity.js';
import { checkPassword, day, hashPassword, issueLogin, recordActivity, registerGoogleMerchant, registerMerchant } from '../services/identity.js';
import type { AuthMail, MailPurpose } from '../services/mail.js';
import { registrationSetting, settingEnabled } from '../services/admin.js';
import { mongoAuthThrottle } from '../services/auth-throttle.js';

const email = z.string().trim().max(254).email().toLowerCase();
const name = z.string().trim().min(2).max(100);
const password = z.string().min(15).max(128).refine(value => value.trim().length >= 15);
const token = z.string().regex(tokenPattern);
const wrongToken = () => new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or expired.');
const unavailable = () => new ApiError(503, 'AUTH_UNAVAILABLE', 'Account services are temporarily unavailable.');

export function createIdentityRouter(env: Env, ready: () => boolean, mail: AuthMail | undefined, logDeliveryFailure: (requestId: string) => void, throttleReady: () => boolean) {
    const router = Router();
    router.use((_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(unavailable());
        next();
    });
    router.use(browserWrites(env));
    function throttled(namespace: string, limit: number, byAccount = false) {
        const windowMs = 15 * 60_000;
        return rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false,
            ...(env.AUTH_THROTTLE_STORE === 'mongo' && { store: mongoAuthThrottle(namespace, env.AUTH_THROTTLE_KEY, windowMs, throttleReady) }),
            ...(byAccount && { keyGenerator: req => {
                const address = email.safeParse(req.body?.email);
                return address.success ? digest(address.data) : 'invalid-address';
            } }),
            handler: (_req, _res, next) => next(new ApiError(429, 'AUTH_THROTTLED', 'Too many attempts. Try again later.')),
        });
    }
    const emailLimit = throttled('email-ip', 12);
    const loginLimit = throttled('login-ip', 25);
    const accountLimit = throttled('login-account', 8, true);
    const tokenLimit = throttled('token-ip', 20);
    const googleLimit = throttled('google-ip', 12);

    async function deliver(address: string, purpose: MailPurpose, value: string, requestId: string) {
        try {
            await mail?.(address, purpose, value);
        } catch {
            logDeliveryFailure(requestId);
        }
    }

    router.post('/register', emailLimit, async (req, res) => {
        if (!await settingEnabled(registrationSetting)) throw new ApiError(503, 'REGISTRATION_PAUSED', 'New merchant registration is temporarily paused.');
        if (!mail) throw new ApiError(503, 'EMAIL_UNAVAILABLE', 'Registration requires configured email delivery.');
        const input = z.object({ name, merchantName: name, email, password }).strict().parse(req.body);
        const verification = await registerMerchant(input, res.locals.requestId);
        if (verification) await deliver(input.email, 'verify', verification, res.locals.requestId);
        res.status(202).json({ accepted: true });
    });

    router.post('/google', googleLimit, async (req, res) => {
        if (!env.FIREBASE_PROJECT_ID) throw new ApiError(503, 'GOOGLE_SIGN_IN_UNAVAILABLE', 'Google sign-in is not configured.');
        if (!await settingEnabled(registrationSetting)) throw new ApiError(503, 'REGISTRATION_PAUSED', 'New merchant registration is temporarily paused.');
        const input = z.object({ idToken: z.string().min(100).max(8192), merchantName: name }).strict().parse(req.body);
        let claims;
        try {
            const firebaseApp = (() => { try { return getApp('seller-central-auth'); } catch { return initializeApp({ projectId: env.FIREBASE_PROJECT_ID }, 'seller-central-auth'); } })();
            claims = await getAuth(firebaseApp).verifyIdToken(input.idToken);
        }
        catch { throw new ApiError(401, 'GOOGLE_TOKEN_INVALID', 'Google sign-in expired. Please try again.'); }
        const emailValue = email.safeParse(claims.email);
        if (!claims.email_verified || !emailValue.success || claims.firebase?.sign_in_provider !== 'google.com') {
            throw new ApiError(403, 'GOOGLE_ACCOUNT_UNVERIFIED', 'Use a Google account with a verified email address.');
        }
        let user = await User.findOne({ email: emailValue.data }).select('_id name credentialVersion verifiedAt');
        const previous = readToken(req, env);
        if (!user) {
            try {
                user = await registerGoogleMerchant({
                    name: z.string().trim().min(2).max(100).parse(claims.name || emailValue.data.split('@')[0]),
                    email: emailValue.data,
                    merchantName: input.merchantName,
                }, res.locals.requestId);
            } catch (error) {
                if (error instanceof Error && error.message === 'ACCOUNT_EXISTS') throw new ApiError(409, 'ACCOUNT_EXISTS', 'This email already has a Seller Central account. Sign in with its existing method.');
                throw error;
            }
        } else if (!user.verifiedAt) {
            await User.updateOne({ _id: user._id }, { $set: { verifiedAt: new Date() }, $unset: { verificationDigest: 1, verificationExpires: 1 } });
        }
        const loginUser = user;
        const { token: value, expiresAt } = await issueLogin(loginUser, true, res.locals.requestId, previous ? digest(previous) : undefined);
        setSessionCookie(res, env, value, true, expiresAt);
        res.status(204).end();
    });

    router.post('/verify', tokenLimit, async (req, res) => {
        const input = z.object({ token }).strict().parse(req.body);
        await mongoose.connection.transaction(async session => {
            const user = await User.findOneAndUpdate(
                { verificationDigest: digest(input.token), verificationExpires: { $gt: new Date() }, verifiedAt: { $exists: false } },
                { $set: { verifiedAt: new Date() }, $unset: { verificationDigest: 1, verificationExpires: 1 } },
                { session },
            );
            if (!user) throw wrongToken();
            await recordActivity('email_verified', res.locals.requestId, user._id, session);
        });
        res.status(204).end();
    });

    for (const [path, purpose] of [['/resend-verification', 'verify'], ['/forgot-password', 'reset']] as const) {
        router.post(path, emailLimit, async (req, res) => {
            if (!mail) throw new ApiError(503, 'EMAIL_UNAVAILABLE', 'Account email delivery is unavailable.');
            const input = z.object({ email }).strict().parse(req.body);
            const value = newToken();
            const now = new Date();
            const verification = purpose === 'verify';
            const patch = verification
                ? { verificationDigest: digest(value), verificationExpires: new Date(now.getTime() + day) }
                : { resetDigest: digest(value), resetExpires: new Date(now.getTime() + 30 * 60_000) };
            const user = await User.findOneAndUpdate(
                { email: input.email, verifiedAt: { $exists: !verification } },
                { $set: patch },
            ).select('_id').lean();
            if (user) await deliver(input.email, purpose, value, res.locals.requestId);
            res.status(202).json({ accepted: true });
        });
    }

    router.post('/reset', tokenLimit, async (req, res) => {
        const input = z.object({ token, password }).strict().parse(req.body);
        const filter = { resetDigest: digest(input.token), resetExpires: { $gt: new Date() } };
        if (!await User.exists(filter)) throw wrongToken();
        const passwordHash = await hashPassword(input.password);
        await mongoose.connection.transaction(async session => {
            const user = await User.findOneAndUpdate(
                { ...filter, resetExpires: { $gt: new Date() } },
                { $set: { passwordHash }, $inc: { credentialVersion: 1 }, $unset: { resetDigest: 1, resetExpires: 1 } },
                { session },
            );
            if (!user) throw wrongToken();
            await SellerSession.deleteMany({ userId: user._id }, { session });
            await recordActivity('password_reset', res.locals.requestId, user._id, session);
        });
        clearSessionCookie(res, env);
        res.status(204).end();
    });

    router.post('/login', loginLimit, accountLimit, async (req, res) => {
        const input = z.object({ email, password: z.string().min(1).max(128), remember: z.boolean().default(false) }).strict().parse(req.body);
        const user = await User.findOne({ email: input.email }).select('+passwordHash').lean();
        if (!await checkPassword(user?.passwordHash ?? undefined, input.password) || !user) {
            await recordActivity('login_denied', res.locals.requestId, user?._id);
            throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
        }
        if (!user.verifiedAt) throw new ApiError(403, 'EMAIL_UNVERIFIED', 'Verify your email before signing in.');
        const previous = readToken(req, env);
        const { token: value, expiresAt } = await issueLogin(user, input.remember, res.locals.requestId, previous && digest(previous));
        setSessionCookie(res, env, value, input.remember, expiresAt);
        res.status(204).end();
    });

    router.get('/session', async (req, res) => {
        const { user } = await authenticate(req, env);
        const memberships = await Membership.find({ userId: user._id }).select('merchantId role').limit(100).lean();
        const merchants = await Merchant.find({ _id: { $in: memberships.map(item => item.merchantId) }, status: { $ne: 'suspended' } }).select('name status').lean();
        const roles = new Map(memberships.map(item => [item.merchantId.toString(), item.role]));
        res.json({
            user: { id: user._id, name: user.name, email: user.email, role: user.role },
            merchants: merchants.map(merchant => ({ id: merchant._id, name: merchant.name, status: merchant.status, role: roles.get(merchant._id.toString()) })),
        });
    });

    router.post('/session/rotate', async (req, res) => {
        const current = await authenticate(req, env);
        const value = newToken();
        const now = new Date();
        const rotated = await mongoose.connection.transaction(async session => {
            const updated = await SellerSession.findOneAndUpdate(
                { _id: current.session._id, digest: current.session.digest, expiresAt: { $gt: now }, rotatedAt: { $lte: new Date(now.getTime() - 15 * 60_000) } },
                { $set: { digest: digest(value), rotatedAt: now } },
                { session },
            );
            if (!updated) return false;
            await recordActivity('session_rotated', res.locals.requestId, current.user._id, session);
            return true;
        });
        if (rotated) setSessionCookie(res, env, value, current.session.remember, current.session.expiresAt);
        res.status(204).end();
    });

    router.post('/logout', async (req, res) => {
        const value = readToken(req, env);
        if (value) {
            await mongoose.connection.transaction(async session => {
                const deleted = await SellerSession.findOneAndDelete({ digest: digest(value) }, { session });
                if (deleted) await recordActivity('logout', res.locals.requestId, deleted.userId, session);
            });
        }
        clearSessionCookie(res, env);
        res.status(204).end();
    });

    router.post('/sessions/revoke-all', async (req, res) => {
        const { user } = await authenticate(req, env);
        await mongoose.connection.transaction(async session => {
            await User.updateOne({ _id: user._id }, { $inc: { credentialVersion: 1 } }, { session });
            await SellerSession.deleteMany({ userId: user._id }, { session });
            await recordActivity('sessions_revoked', res.locals.requestId, user._id, session);
        });
        clearSessionCookie(res, env);
        res.status(204).end();
    });

    router.get('/activity', async (req, res) => {
        const { user } = await authenticate(req, env);
        const query = z.object({ before: z.string().regex(/^[a-f\d]{24}$/i).optional() }).strict().parse(req.query);
        const results = await AuthActivity.find({ userId: user._id, ...(query.before && { _id: { $lt: query.before } }) })
            .sort({ _id: -1 }).limit(51).select('event createdAt').lean();
        const items = results.slice(0, 50);
        res.json({ items: items.map(item => ({ id: item._id, event: item.event, createdAt: item.createdAt })), next: results.length > 50 ? items[49]._id : null });
    });

    router.post('/profile', async (req, res) => {
        const { user } = await authenticate(req, env);
        const input = z.object({ name }).strict().parse(req.body);
        await User.updateOne({ _id: user._id }, { $set: { name: input.name } });
        res.status(204).end();
    });

    return router;
}

export function createMerchantAccessRouter(env: Env) {
    const router = Router();
    router.use((_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        next();
    });
    router.get('/merchants/:merchantId', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant, membership } = await requireMerchant(user._id, req.params.merchantId);
        res.json({ id: merchant._id, name: merchant.name, status: merchant.status, role: membership.role });
    });
    router.get('/admin/access', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        res.json({ role: 'admin' });
    });
    return router;
}
