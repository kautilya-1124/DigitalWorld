import { Router } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, requireMerchant } from '../middleware/identity.js';
import { MerchantEvent } from '../models/events.js';
import { objectId } from '../services/catalog.js';
import { eventMessage } from '../services/events.js';

export function createEventsRouter(env: Env, ready: () => boolean) {
    const router = Router();
    router.get('/merchants/:merchantId/events', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) throw new ApiError(503, 'EVENTS_UNAVAILABLE', 'Merchant notifications are temporarily unavailable.');
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId));
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const rows = await MerchantEvent.find({ merchantId: merchant._id, ...(before && { _id: { $lt: before } }) })
            .sort({ _id: -1 }).limit(26).lean();
        res.json({ items: rows.slice(0, 25).map(eventMessage), next: rows.length > 25 ? rows[24]._id.toString() : null });
    });
    return router;
}
