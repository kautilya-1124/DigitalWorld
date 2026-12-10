import { Router } from 'express';
import mongoose, { type Types } from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireAdmin } from '../middleware/identity.js';
import { AdminSetting, SellerDispute, disputeKinds, disputeOutcomes, disputeStates } from '../models/admin.js';
import { AuthActivity, Merchant, adminAuditEvents } from '../models/identity.js';
import { SellerOrder } from '../models/order.js';
import { OrderReturn } from '../models/returns.js';
import { auditAdmin, categorySetting, conflict, isDuplicate, registrationSetting } from '../services/admin.js';
import { categories, marketplace, objectId, revision } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';

const merchantStates = ['onboarding', 'approved', 'suspended'] as const;
const cursor = z.object({ before: objectId.optional() }).strict();
const settingInput = z.object({ enabled: z.boolean(), revision }).strict();
const rowsPerPage = 25;
const beforeId = (before?: string) => before ? { _id: { $lt: before } } : {};
const page = <T extends { _id: Types.ObjectId }>(items: T[]) => ({ items: items.slice(0, rowsPerPage),
    next: items.length > rowsPerPage ? items[rowsPerPage - 1]._id : null });

export function createAdminRouter(env: Env, services: {
    ready: () => boolean; database: () => boolean; readiness: Record<string, () => boolean>; publish: PublishMerchantEvent;
}) {
    const router = Router();
    const path = '/admin/platform';
    router.use(path, async (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        res.locals.adminActor = user._id;
        next();
    }, browserWrites(env));

    router.get(path + '/health', (_req, res) => {
        res.json({ databaseConnected: services.database(), services: Object.entries(services.readiness).map(([name, ready]) => ({ name, ready: ready() })),
            checkedAt: new Date().toISOString() });
    });

    router.use(path, (_req, _res, next) => {
        if (!services.ready()) throw new ApiError(503, 'PLATFORM_ADMIN_UNAVAILABLE', 'Platform administration storage is temporarily unavailable.');
        next();
    });

    router.get(path + '/merchants', async (req, res) => {
        const { before, status } = cursor.extend({ status: z.enum(merchantStates).optional() }).parse(req.query);
        const rows = await Merchant.find({ ...beforeId(before), ...(status && { status }) })
            .select('name status adminRevision createdAt').sort({ _id: -1 }).limit(rowsPerPage + 1).lean();
        res.json(page(rows.map(row => ({ ...row, adminRevision: row.adminRevision ?? 0 }))));
    });

    router.post(path + '/merchants/:merchantId/status', async (req, res) => {
        const merchantId = objectId.parse(req.params.merchantId).toLowerCase();
        const input = z.object({ revision, action: z.enum(['suspend', 'reactivate']) }).strict().parse(req.body);
        const suspending = input.action === 'suspend';
        if (!suspending && input.revision === 0) throw conflict();
        const revisionFilter = input.revision === 0 ? { $or: [{ adminRevision: 0 }, { adminRevision: { $exists: false } }] }
            : { adminRevision: input.revision };
        const status = suspending ? 'suspended' : 'approved';
        await mongoose.connection.transaction(async session => {
            const updated = await Merchant.findOneAndUpdate({ _id: merchantId, status: suspending ? 'approved' : 'suspended', ...revisionFilter },
                { $set: { status }, $inc: { adminRevision: 1 } }, { session });
            if (!updated) throw conflict();
            await auditAdmin(suspending ? 'merchant_suspended' : 'merchant_reactivated', res.locals.adminActor, res.locals.requestId, merchantId, status, session);
            await services.publish(updated._id, 'merchant.verification.updated', updated._id, session);
        });
        res.json({ status, revision: input.revision + 1 });
    });

    router.get(path + '/analytics', async (_req, res) => {
        const byStatus = await Merchant.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]).option({ maxTimeMS: 5000 });
        const [orders, returns, openDisputes] = await Promise.all([
            services.readiness.Orders?.() ? SellerOrder.countDocuments().hint('_id_').maxTimeMS(5000) : null,
            services.readiness.Returns?.() ? OrderReturn.countDocuments().hint('_id_').maxTimeMS(5000) : null,
            SellerDispute.countDocuments({ state: { $ne: 'resolved' } }).maxTimeMS(5000),
        ]);
        res.json({ merchants: Object.fromEntries(merchantStates.map(status => [status, byStatus.find(row => row._id === status)?.count ?? 0])),
            orders, returns, openDisputes, checkedAt: new Date().toISOString() });
    });

    router.get(path + '/audit', async (req, res) => {
        const { before } = cursor.parse(req.query);
        res.json(page(await AuthActivity.find({ ...beforeId(before), event: { $in: adminAuditEvents } }).select('event requestId userId subject decision createdAt')
            .sort({ _id: -1 }).limit(rowsPerPage + 1).maxTimeMS(5000).lean()));
    });

    router.get(path + '/security', async (_req, res) => {
        const since = new Date(Date.now() - 24 * 60 * 60_000);
        const filter = { event: 'login_denied', createdAt: { $gte: since } };
        const [count, recent] = await Promise.all([AuthActivity.countDocuments(filter).maxTimeMS(5000),
            AuthActivity.find(filter).select('createdAt requestId').sort({ createdAt: -1, _id: -1 }).limit(rowsPerPage).maxTimeMS(5000).lean()]);
        res.json({ deniedLogins: count, since, recent });
    });

    router.get(path + '/settings', async (_req, res) => {
        const registry = marketplace.options.flatMap(market => categories[market].map(category => ({ marketplace: market, category,
            key: categorySetting(market, category) })));
        const rows = await AdminSetting.find({ _id: { $in: [registrationSetting, ...registry.map(row => row.key)] } }).select('enabled revision').lean();
        const saved = new Map(rows.map(row => [row._id, row]));
        const setting = (key: string) => ({ enabled: saved.get(key)?.enabled ?? true, revision: saved.get(key)?.revision ?? 0 });
        res.json({ registration: setting(registrationSetting), categories: registry.map(({ key, ...category }) => ({ ...category, ...setting(key) })) });
    });

    router.put(path + '/settings', async (req, res) => {
        const input = z.discriminatedUnion('kind', [settingInput.extend({ kind: z.literal('registration') }),
            settingInput.extend({ kind: z.literal('category'), marketplace, category: z.string().min(1).max(40) }),
        ]).parse(req.body);
        let key = registrationSetting;
        if (input.kind === 'category') {
            const allowed: readonly string[] = categories[input.marketplace];
            if (!allowed.includes(input.category)) throw new ApiError(400, 'CATEGORY_UNKNOWN', 'Select a registered marketplace category.');
            key = categorySetting(input.marketplace, input.category);
        }
        try {
            await mongoose.connection.transaction(async session => {
                const update = await AdminSetting.updateOne({ _id: key, revision: input.revision },
                    { $set: { enabled: input.enabled }, $inc: { revision: 1 } }, { session, upsert: input.revision === 0 });
                if (!update.matchedCount && !update.upsertedCount) throw conflict();
                await auditAdmin('platform_setting_changed', res.locals.adminActor, res.locals.requestId, key, input.enabled ? 'enabled' : 'paused', session);
            });
        } catch (error) { if (isDuplicate(error)) throw conflict(); throw error; }
        res.status(204).end();
    });

    router.get(path + '/returns', async (req, res) => {
        if (!services.readiness.Returns?.()) throw new ApiError(503, 'RETURNS_UNAVAILABLE', 'Return records are temporarily unavailable.');
        const { before, state } = cursor.extend({ state: z.enum(['requested', 'approved', 'rejected', 'received', 'refunded']).optional() }).parse(req.query);
        res.json(page(await OrderReturn.find({ ...beforeId(before), ...(state && { state }) })
            .select('orderId merchantId currency requestedMinor allocatedMinor state createdAt').sort({ _id: -1 }).limit(rowsPerPage + 1).maxTimeMS(5000).lean()));
    });

    router.get(path + '/disputes', async (req, res) => {
        const { before, state } = cursor.extend({ state: z.enum(disputeStates).optional() }).parse(req.query);
        res.json(page(await SellerDispute.find({ ...beforeId(before), ...(state && { state }) }).sort({ _id: -1 }).limit(rowsPerPage + 1).lean()));
    });

    router.post(path + '/disputes', async (req, res) => {
        if (!services.readiness.Orders?.()) throw new ApiError(503, 'ORDERS_UNAVAILABLE', 'Order records are temporarily unavailable.');
        const input = z.object({ orderId: objectId, kind: z.enum(disputeKinds) }).strict().parse(req.body);
        try {
            const id = await mongoose.connection.transaction(async session => {
                const order = await SellerOrder.findById(input.orderId).select('merchantId').session(session).lean();
                if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Seller order not found.');
                const [record] = await SellerDispute.create([{ ...input, merchantId: order.merchantId }], { session });
                await auditAdmin('dispute_opened', res.locals.adminActor, res.locals.requestId, record.id, input.kind, session);
                return record._id;
            });
            res.status(201).json({ id });
        } catch (error) { if (isDuplicate(error)) throw new ApiError(409, 'DISPUTE_EXISTS', 'This seller order already has a dispute case.'); throw error; }
    });

    router.post(path + '/disputes/:disputeId/decision', async (req, res) => {
        const disputeId = objectId.parse(req.params.disputeId).toLowerCase();
        const input = z.discriminatedUnion('action', [z.object({ revision, action: z.literal('review') }).strict(),
            z.object({ revision, action: z.literal('resolve'), outcome: z.enum(disputeOutcomes) }).strict()]).parse(req.body);
        const review = input.action === 'review';
        await mongoose.connection.transaction(async session => {
            const updated = await SellerDispute.updateOne({ _id: disputeId, revision: input.revision, state: review ? 'open' : 'in-review' },
                { $set: review ? { state: 'in-review' } : { state: 'resolved', outcome: input.outcome }, $inc: { revision: 1 } }, { session });
            if (!updated.modifiedCount) throw conflict();
            await auditAdmin(review ? 'dispute_reviewed' : 'dispute_resolved', res.locals.adminActor, res.locals.requestId,
                disputeId, review ? 'in-review' : input.outcome, session);
        });
        res.status(204).end();
    });

    return router;
}
