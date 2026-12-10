import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireAdmin, requireMerchant } from '../middleware/identity.js';
import { SettlementEntry, SettlementPolicy } from '../models/settlement.js';
import { RefundAllocation } from '../models/returns.js';
import { categories, marketplace, objectId } from '../services/catalog.js';
import { postOrderEarnings, settlementInput } from '../services/settlement-ledger.js';
import { auditAdmin } from '../services/admin.js';

const bps = z.number().int().min(0).max(10_000);
const policyInput = z.object({
    marketplace,
    version: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/),
    marketplaceBps: bps,
    categoryBps: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,59}$/), bps),
    merchantBps: z.record(z.string().regex(/^[a-f\d]{24}$/), bps),
}).strict().refine(input => {
    const allowed: readonly string[] = categories[input.marketplace];
    return Object.keys(input.categoryBps).every(category => allowed.includes(category));
});

export function createSettlementsRouter(env: Env, ready: () => boolean) {
    const router = Router();
    const adminPath = '/admin/settlements';
    const statement = '/merchants/:merchantId/settlements';
    router.use([adminPath, statement], (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'SETTLEMENTS_UNAVAILABLE', 'Settlement records are temporarily unavailable.'));
        next();
    }, browserWrites(env));

    router.get(adminPath + '/policies', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const rows = await SettlementPolicy.find(before ? { _id: { $lt: before } } : {}).select('marketplace version marketplaceBps categoryBps merchantBps createdAt')
            .sort({ _id: -1 }).limit(26);
        res.json({ items: rows.slice(0, 25).map(row => row.toObject({ flattenMaps: true })), next: rows.length > 25 ? rows[24]._id : null });
    });
    router.post(adminPath + '/policies', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const input = policyInput.parse(req.body);
        try {
            const policy = await mongoose.connection.transaction(async session => {
                const [created] = await SettlementPolicy.create([{ ...input, createdBy: user._id }], { session });
                await auditAdmin('commission_policy_created', user._id, res.locals.requestId, created.id, 'created', session);
                return created;
            });
            res.status(201).json({ id: policy._id, version: policy.version });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
                throw new ApiError(409, 'POLICY_EXISTS', 'This policy version already exists for the marketplace.');
            }
            throw error;
        }
    });
    router.post(adminPath + '/orders/:orderId', async (req, res) => {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        const result = await postOrderEarnings(objectId.parse(req.params.orderId), settlementInput.parse(req.body), user._id);
        res.status(result.replay ? 200 : 201).json(result);
    });
    router.get(statement, async (req, res) => {
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId), ['owner', 'manager']);
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const scope = { merchantId: merchant._id, ...(before && { _id: { $lt: before } }) };
        const [entries, allocations] = await Promise.all([
            SettlementEntry.find(scope)
            .select('orderId kind currency grossMinor commissionMinor transactionFeeMinor shippingDeductionMinor netMinor policyVersion createdAt')
            .sort({ _id: -1 }).limit(26).lean(),
            RefundAllocation.find({ ...scope, policyVersion: { $exists: true } })
                .select('orderId currency amountMinor commissionCreditMinor policyVersion createdAt').sort({ _id: -1 }).limit(26).lean(),
        ]);
        const rows = [...entries, ...allocations.map(row => ({
            _id: row._id, orderId: row.orderId, currency: row.currency, createdAt: row.createdAt,
            policyVersion: row.policyVersion, kind: 'refund-allocation', grossMinor: -row.amountMinor,
            commissionMinor: -row.commissionCreditMinor, transactionFeeMinor: 0, shippingDeductionMinor: 0,
            netMinor: row.commissionCreditMinor - row.amountMinor,
        }))].sort((a, b) => b._id.toHexString().localeCompare(a._id.toHexString()));
        res.json({ items: rows.slice(0, 25), next: rows.length > 25 ? rows[24]._id : null });
    });
    return router;
}
