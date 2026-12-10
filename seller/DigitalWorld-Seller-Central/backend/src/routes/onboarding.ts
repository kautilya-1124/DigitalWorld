import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireAdmin, requireMerchant } from '../middleware/identity.js';
import { Merchant } from '../models/identity.js';
import { Onboarding } from '../models/onboarding.js';
import { recordActivity } from '../services/identity.js';
import { auditAdmin } from '../services/admin.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { completeDraft, docKind, documentBytes, draftInput, privateOnboardingStorage, uploadInput } from '../services/onboarding.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const revision = z.number().int().nonnegative();
const editable = { $in: ['draft', 'rejected'] };
const conflict = () => new ApiError(409, 'ONBOARDING_CHANGED', 'Reload the application before making further changes.');
const missing = () => new ApiError(404, 'ONBOARDING_NOT_FOUND', 'Application not found.');

export function createOnboardingRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    const storage = env.KYC_ENCRYPTION_KEY && privateOnboardingStorage(Buffer.from(env.KYC_ENCRYPTION_KEY, 'hex'));
    const terms = { url: env.KYC_TERMS_URL, version: env.KYC_TERMS_VERSION };
    const sellerPath = '/merchants/:merchantId/onboarding';
    const adminPath = '/admin/onboarding';
    const expiry = 'private, no-store';

    for (const path of [sellerPath, adminPath]) {
        router.use(path, (_req, res, next) => {
            res.set('Cache-Control', expiry);
            if (!storage || !ready()) return next(new ApiError(503, 'ONBOARDING_UNAVAILABLE', 'Merchant onboarding requires configured private storage and policies.'));
            next();
        }, browserWrites(env));
    }

    const cipher = () => {
        if (!storage) throw new ApiError(503, 'ONBOARDING_UNAVAILABLE', 'Merchant onboarding is unavailable.');
        return storage;
    };

    async function readApplication(merchantId: string, adminReview = false) {
        const application = await Onboarding.findOne({ merchantId, ...(adminReview && { status: 'submitted' }) }).select('+encryptedDraft').lean();
        if (!application && adminReview) throw missing();
        if (!application) return { status: 'draft', revision: 0, draft: {}, documentKinds: [], history: [], terms };
        const { status, revision, encryptedDraft, documentKinds, history, acceptedTerms } = application;
        return {
            status, revision, documentKinds, acceptedTerms, terms,
            draft: draftInput.parse(cipher().open(merchantId + ':draft', encryptedDraft)),
            history: history.map(({ status, at, reason }) => ({ status, at, reason })),
        };
    }

    router.get(sellerPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, id.parse(req.params.merchantId), ['owner']);
        res.json(await readApplication(merchant._id.toString()));
    });

    router.put(sellerPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, id.parse(req.params.merchantId), ['owner']);
        const merchantId = merchant._id.toString();
        const input = z.object({ revision, draft: draftInput }).strict().parse(req.body);
        try {
            const change = await Onboarding.findOneAndUpdate(
                { merchantId, status: editable, revision: input.revision },
                {
                    $set: { encryptedDraft: cipher().seal(merchantId + ':draft', input.draft) },
                    $setOnInsert: { status: 'draft' }, $inc: { revision: 1 },
                },
                { new: true, upsert: input.revision === 0 },
            );
            if (!change) throw conflict();
            res.json({ revision: change.revision });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) throw conflict();
            throw error;
        }
    });

    router.post(sellerPath + '/documents', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, id.parse(req.params.merchantId), ['owner']);
        const merchantId = merchant._id.toString();
        const input = uploadInput.parse(req.body);
        documentBytes(input);
        const changed = await Onboarding.findOneAndUpdate(
            { merchantId, status: editable, revision: input.revision },
            {
                $set: { ['encryptedDocuments.' + input.kind]: cipher().seal(merchantId + ':' + input.kind, { contents: input.contents, mime: input.mime }) },
                $addToSet: { documentKinds: input.kind }, $inc: { revision: 1 },
            },
            { new: true },
        );
        if (!changed) throw conflict();
        res.json({ revision: changed.revision, documentKinds: changed.documentKinds });
    });

    router.post(sellerPath + '/submit', async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, id.parse(req.params.merchantId), ['owner']);
        const merchantId = merchant._id.toString();
        const input = z.object({ revision, termsVersion: z.literal(terms.version) }).strict().parse(req.body);
        const filter = { merchantId, status: editable, revision: input.revision };
        const current = await Onboarding.findOne(filter).select('+encryptedDraft').lean();
        if (!current) throw conflict();
        const data = completeDraft.safeParse(cipher().open(merchantId + ':draft', current.encryptedDraft));
        if (!data.success) throw new ApiError(400, 'ONBOARDING_INCOMPLETE', 'Complete all required fields before submitting.');
        const required = data.data.merchantType === 'individual' ? ['tax', 'bank'] : ['tax', 'bank', 'business'];
        if (!required.every(kind => current.documentKinds.includes(kind))) {
            throw new ApiError(400, 'DOCUMENTS_REQUIRED', 'Upload the required supporting documents.');
        }
        const at = new Date();
        await mongoose.connection.transaction(async session => {
            const changed = await Onboarding.updateOne(filter, {
                $set: { status: 'submitted', acceptedTerms: { version: terms.version, at } },
                $inc: { revision: 1 },
                $push: { history: { status: 'submitted', actor: user._id, at } },
            }, { session });
            if (!changed.modifiedCount) throw conflict();
            await publish(merchant._id, 'merchant.verification.updated', current._id, session);
        });
        res.status(204).end();
    });

    router.get(adminPath, async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const { before } = z.object({ before: id.optional() }).strict().parse(req.query);
        const records = await Onboarding.find({ status: 'submitted', ...(before && { _id: { $lt: before } }) })
            .select('merchantId revision updatedAt').sort({ _id: -1 }).limit(26).lean();
        res.json({ items: records.slice(0, 25), next: records.length > 25 ? records[24]._id : null });
    });

    router.get(adminPath + '/:merchantId', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const merchantId = id.parse(req.params.merchantId).toLowerCase();
        const application = await readApplication(merchantId, true);
        await recordActivity('kyc_review_accessed', res.locals.requestId, user._id);
        res.json(application);
    });

    router.get(adminPath + '/:merchantId/documents/:kind', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const merchantId = id.parse(req.params.merchantId).toLowerCase();
        const kind = docKind.parse(req.params.kind);
        const application = await Onboarding.findOne({ merchantId, status: 'submitted' }).select('+encryptedDocuments');
        const encrypted = application?.encryptedDocuments?.get(kind);
        if (!encrypted) throw missing();
        const document = z.object({ contents: z.string(), mime: z.string() }).parse(cipher().open(merchantId + ':' + kind, encrypted));
        await recordActivity('kyc_document_accessed', res.locals.requestId, user._id);
        const extension = document.mime === 'application/pdf' ? 'pdf' : document.mime === 'image/jpeg' ? 'jpg' : 'png';
        res.attachment(kind + '.' + extension).type('application/octet-stream').send(Buffer.from(document.contents, 'base64'));
    });

    router.post(adminPath + '/:merchantId/decision', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const merchantId = id.parse(req.params.merchantId).toLowerCase();
        const input = z.discriminatedUnion('status', [
            z.object({ revision, status: z.literal('approved') }).strict(),
            z.object({ revision, status: z.literal('rejected'), reason: z.string().trim().min(5).max(500) }).strict(),
        ]).parse(req.body);
        await mongoose.connection.transaction(async session => {
            const merchant = await Merchant.findOne({ _id: merchantId, status: 'onboarding' }, null, { session });
            if (!merchant) throw conflict();
            const change = await Onboarding.findOneAndUpdate(
                { merchantId, status: 'submitted', revision: input.revision },
                {
                    $set: { status: input.status }, $inc: { revision: 1 },
                    $push: { history: { status: input.status, actor: user._id, at: new Date(), ...('reason' in input && { reason: input.reason }) } },
                },
                { session },
            );
            if (!change) throw conflict();
            if (input.status === 'approved') await Merchant.updateOne({ _id: merchantId }, { $set: { status: 'approved' } }, { session });
            await auditAdmin('kyc_decision', user._id, res.locals.requestId, merchantId, input.status, session);
            await publish(merchant._id, 'merchant.verification.updated', change._id, session);
        });
        res.status(204).end();
    });

    return router;
}
