import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, digest, newToken, requireMerchant, tokenPattern } from '../middleware/identity.js';
import { Merchant, Membership, User } from '../models/identity.js';
import { StaffInvitation, Store } from '../models/store.js';
import { day } from '../services/identity.js';
import type { AuthMail } from '../services/mail.js';
import { documentBytes, uploadInput } from '../services/onboarding.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const slug = z.string().min(3).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const roles = z.enum(['manager', 'staff']);
const imageKind = z.enum(['logo', 'banner']);
const revision = z.number().int().nonnegative();
const storeFields = z.object({
    name: z.string().trim().min(2).max(100),
    slug,
    description: z.string().trim().max(2000),
    publicEmail: z.union([z.email(), z.literal('')]),
    shippingPolicy: z.string().trim().max(5000),
    returnPolicy: z.string().trim().max(5000),
    accent: z.string().regex(/^#[a-f\d]{6}$/i),
    status: z.enum(['draft', 'published']),
    revision,
}).strict();
const imageInput = uploadInput.pick({ contents: true, revision: true }).extend({ mime: z.enum(['image/png', 'image/jpeg']) });
const changed = () => new ApiError(409, 'STORE_CHANGED', 'Reload the store before making further changes.');
const missing = () => new ApiError(404, 'STORE_NOT_FOUND', 'Store not found.');

export function createStoreRouter(env: Env, ready: () => boolean, mail?: AuthMail, logDeliveryFailure?: (requestId: string) => void) {
    const router = Router();
    const storePath = '/merchants/:merchantId/store';
    const staffPath = '/merchants/:merchantId/staff';
    const publicPath = '/public/stores/:slug';

    for (const path of [storePath, staffPath, publicPath, '/staff/accept']) {
        router.use(path, (_req, res, next) => {
            res.set('Cache-Control', 'private, no-store');
            if (!ready()) return next(new ApiError(503, 'STORE_UNAVAILABLE', 'Store management is temporarily unavailable.'));
            next();
        }, browserWrites(env));
    }

    async function member(req: Request, permissions?: readonly string[]) {
        const { user } = await authenticate(req, env);
        const access = await requireMerchant(user._id, id.parse(req.params.merchantId), permissions);
        return { user, ...access };
    }

    function requireApproval(status: string) {
        if (status !== 'approved') throw new ApiError(403, 'APPROVAL_REQUIRED', 'Complete merchant approval before creating a store.');
    }

    router.get(storePath, async (req, res) => {
        const { merchant, membership } = await member(req);
        res.json({ store: await Store.findOne({ merchantId: merchant._id }).lean(), merchantStatus: merchant.status, role: membership.role });
    });

    router.put(storePath, async (req, res) => {
        const { merchant, membership } = await member(req, ['owner', 'manager']);
        requireApproval(merchant.status);
        const input = storeFields.parse(req.body);
        const existing = await Store.findOne({ merchantId: merchant._id }).select('status slug').lean();
        if (membership.role !== 'owner' && (input.status !== (existing?.status ?? 'draft') || (existing?.status === 'published' && input.slug !== existing.slug))) {
            throw new ApiError(403, 'ROLE_REQUIRED', 'Only the owner can change publication or a published store address.');
        }
        if (input.status === 'published' && (!input.description || !input.shippingPolicy || !input.returnPolicy)) {
            throw new ApiError(400, 'STORE_INCOMPLETE', 'Add a description, shipping policy, and return policy before publishing.');
        }
        const { revision: expected, ...fields } = input;
        try {
            const entry = await Store.findOneAndUpdate(
                { merchantId: merchant._id, revision: expected },
                { $set: fields, $inc: { revision: 1 } },
                { upsert: expected === 0, new: true },
            ).lean();
            if (!entry) throw changed();
            res.json({ store: entry });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
                const keys = 'keyPattern' in error && error.keyPattern && typeof error.keyPattern === 'object' ? Object.keys(error.keyPattern) : [];
                if (keys.includes('slug')) throw new ApiError(409, 'STORE_SLUG_TAKEN', 'That store address is already in use.');
                throw changed();
            }
            throw error;
        }
    });

    router.put(storePath + '/assets/:kind', async (req, res) => {
        const { merchant } = await member(req, ['owner', 'manager']);
        requireApproval(merchant.status);
        const kind = imageKind.parse(req.params.kind);
        const input = imageInput.parse(req.body);
        const bytes = documentBytes({ ...input, kind: 'business' });
        const entry = await Store.findOneAndUpdate(
            { merchantId: merchant._id, revision: input.revision },
            { $set: { [kind]: { mime: input.mime, bytes } }, $addToSet: { assets: kind }, $inc: { revision: 1 } },
            { new: true },
        ).lean();
        if (!entry) throw changed();
        res.json({ store: entry });
    });

    async function sendImage(res: Response, storeId: unknown, kind: 'logo' | 'banner') {
        const entry = await Store.findById(storeId).select('+' + kind);
        const image = entry?.[kind];
        if (!image) throw missing();
        res.type(image.mime).send(Buffer.from(image.bytes));
    }

    router.get(storePath + '/assets/:kind', async (req, res) => {
        const { merchant } = await member(req);
        const entry = await Store.findOne({ merchantId: merchant._id }).select('_id').lean();
        if (!entry) throw missing();
        await sendImage(res, entry._id, imageKind.parse(req.params.kind));
    });

    async function findPublished(raw: unknown) {
        const entry = await Store.findOne({ slug: slug.parse(raw), status: 'published' }).lean();
        if (!entry || !await Merchant.exists({ _id: entry.merchantId, status: 'approved' })) throw missing();
        return entry;
    }

    router.get(publicPath, async (req, res) => {
        const { slug, name, description, publicEmail, shippingPolicy, returnPolicy, accent, assets } = await findPublished(req.params.slug);
        res.json({ slug, name, description, publicEmail, shippingPolicy, returnPolicy, accent, assets });
    });

    router.get(publicPath + '/assets/:kind', async (req, res) => {
        const entry = await findPublished(req.params.slug);
        await sendImage(res, entry._id, imageKind.parse(req.params.kind));
    });

    router.get(staffPath, async (req, res) => {
        const { merchant } = await member(req, ['owner']);
        const records = await Membership.find({ merchantId: merchant._id }).select('userId role').sort({ _id: 1 }).limit(100).lean();
        const people = await User.find({ _id: { $in: records.map(record => record.userId) } }).select('name email').lean();
        const byId = new Map(people.map(person => [person._id.toString(), person]));
        const invitations = await StaffInvitation.find({ merchantId: merchant._id, expiresAt: { $gt: new Date() } })
            .select('email role expiresAt').sort({ _id: 1 }).limit(100).lean();
        res.json({
            members: records.flatMap(record => {
                const person = byId.get(record.userId.toString());
                return person ? [{ id: person._id, role: record.role, name: person.name, email: person.email }] : [];
            }),
            invitations,
        });
    });

    router.post(staffPath + '/invitations', async (req, res) => {
        const { merchant } = await member(req, ['owner']);
        requireApproval(merchant.status);
        if (!mail) throw new ApiError(503, 'EMAIL_UNAVAILABLE', 'Staff invitations require configured email delivery.');
        const input = z.object({ email: z.email().trim().toLowerCase(), role: roles }).strict().parse(req.body);
        const token = newToken();
        await StaffInvitation.findOneAndUpdate(
            { merchantId: merchant._id, email: input.email },
            { $set: { role: input.role, tokenDigest: digest(token), expiresAt: new Date(Date.now() + 2 * day) } },
            { upsert: true },
        );
        try { await mail(input.email, 'staff', token); }
        catch { logDeliveryFailure?.(res.locals.requestId); }
        res.status(202).json({ accepted: true });
    });

    router.post('/staff/accept', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { token } = z.object({ token: z.string().regex(tokenPattern) }).strict().parse(req.body);
        await mongoose.connection.transaction(async session => {
            const invitation = await StaffInvitation.findOneAndDelete({
                tokenDigest: digest(token), email: user.email, expiresAt: { $gt: new Date() },
            }, { session });
            if (!invitation || !await Merchant.exists({ _id: invitation.merchantId, status: 'approved' }).session(session)) {
                throw new ApiError(400, 'INVALID_INVITATION', 'This invitation is no longer valid for your account.');
            }
            await Membership.updateOne({ merchantId: invitation.merchantId, userId: user._id },
                { $setOnInsert: { role: invitation.role } }, { upsert: true, session });
        });
        res.status(204).end();
    });

    router.delete(staffPath + '/invitations/:invitationId', async (req, res) => {
        const { merchant } = await member(req, ['owner']);
        await StaffInvitation.deleteOne({ merchantId: merchant._id, _id: id.parse(req.params.invitationId) });
        res.status(204).end();
    });

    router.patch(staffPath + '/members/:userId', async (req, res) => {
        const { merchant } = await member(req, ['owner']);
        const { role } = z.object({ role: roles }).strict().parse(req.body);
        const update = await Membership.updateOne({
            merchantId: merchant._id, userId: id.parse(req.params.userId), role: { $ne: 'owner' },
        }, { $set: { role } });
        if (!update.matchedCount) throw new ApiError(404, 'MEMBER_NOT_FOUND', 'Editable staff member not found.');
        res.status(204).end();
    });

    router.delete(staffPath + '/members/:userId', async (req, res) => {
        const { merchant } = await member(req, ['owner']);
        await Membership.deleteOne({ merchantId: merchant._id, userId: id.parse(req.params.userId), role: { $ne: 'owner' } });
        res.status(204).end();
    });

    return router;
}
