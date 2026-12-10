import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { Product } from '../models/product.js';
import { Promotion } from '../models/promotion.js';
import { objectId } from '../services/catalog.js';
import { campaignInput } from '../services/promotions.js';

export function createPromotionsRouter(env: Env, ready: () => boolean) {
    const router = Router();
    const path = '/merchants/:merchantId/promotions';
    router.use(path, (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'PROMOTIONS_UNAVAILABLE', 'Promotion services are temporarily unavailable.'));
        next();
    }, browserWrites(env));

    async function merchant(req: Request, write = false) {
        const { user } = await authenticate(req, env);
        const access = await requireMerchant(user._id, objectId.parse(req.params.merchantId), write ? ['owner', 'manager'] : undefined);
        if (write && access.merchant.status !== 'approved') throw new ApiError(403, 'APPROVAL_REQUIRED', 'Complete merchant approval before managing campaigns.');
        return access.merchant._id;
    }

    router.get(path, async (req, res) => {
        const merchantId = await merchant(req);
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const rows = await Promotion.find({ merchantId, ...(before && { _id: { $lt: before } }) }).sort({ _id: -1 }).limit(26).lean();
        const now = new Date();
        const items = rows.slice(0, 25).map(row => ({
            ...row, discountedMinor: row.discountedMinor.toString(),
            status: now >= row.endsAt ? 'expired' : !row.enabled ? 'disabled' : now < row.startsAt ? 'scheduled'
                : row.redemptionLimit != null && row.uses >= row.redemptionLimit ? 'exhausted' : 'active',
        }));
        res.json({ items, next: rows.length > 25 ? items[24]._id : null });
    });

    router.post(path, async (req, res) => {
        const merchantId = await merchant(req, true);
        const input = campaignInput.parse(req.body);
        if (input.endsAt <= new Date()) throw new ApiError(400, 'CAMPAIGN_EXPIRED', 'Choose a future campaign end time.');
        const product = input.productId && await Product.findOne({ _id: input.productId, merchantId, marketplace: input.marketplace, status: 'published' })
            .select('sku').lean();
        if (input.productId && !product) {
            throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Published listing not found for this marketplace.');
        }
        try {
            const campaign = await Promotion.create({ ...input, merchantId, productSku: product ? product.sku : undefined });
            res.status(201).json({ id: campaign._id });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
                throw new ApiError(409, 'COUPON_TAKEN', 'This coupon code already belongs to one of your campaigns in this marketplace.');
            }
            throw error;
        }
    });

    router.patch(path + '/:id', async (req, res) => {
        const merchantId = await merchant(req, true);
        const _id = objectId.parse(req.params.id);
        const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
        const campaign = await Promotion.findOneAndUpdate({ _id, merchantId, ...(enabled && { endsAt: { $gt: new Date() } }) }, { enabled });
        if (!campaign) throw new ApiError(404, 'CAMPAIGN_UNAVAILABLE', 'An eligible campaign was not found.');
        res.status(204).end();
    });

    return router;
}
