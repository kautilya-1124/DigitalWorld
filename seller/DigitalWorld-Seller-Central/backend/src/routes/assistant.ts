import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { assistantHelp, assistantQuestion, assistantTopic, draftListing, stockSuggestions, type AssistantProvider } from '../services/assistant.js';
import { objectId, stockCode } from '../services/catalog.js';
import { merchantReport } from '../services/reporting.js';

export function createAssistantRouter(env: Env, services: {
    inventoryReady?: () => boolean; reportsReady?: () => boolean; catalogReady?: () => boolean; provider?: AssistantProvider;
}) {
    const router = Router();
    const path = '/merchants/:merchantId/assistant';
    router.use(path, (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, browserWrites(env));
    async function merchant(req: Request) {
        const { user } = await authenticate(req, env);
        return (await requireMerchant(user._id, objectId.parse(req.params.merchantId), ['owner', 'manager'])).merchant;
    }

    router.get(path, async (req, res) => {
        await merchant(req);
        res.json({ listingDrafts: Boolean(services.provider && services.catalogReady?.()),
            providerConfigured: Boolean(services.provider), imageImprovement: 'provider-required', reviewSummaries: 'review-source-required' });
    });

    router.post(path + '/ask', async (req, res) => {
        const { _id } = await merchant(req);
        const { question } = assistantQuestion.parse(req.body);
        const { topic, days } = assistantTopic(question);
        if (topic === 'publish' || topic === 'returns' || topic === 'promotions') {
            res.json({ kind: 'help', ...assistantHelp[topic] });
            return;
        }
        if (topic === 'stock') {
            if (!services.inventoryReady?.()) throw new ApiError(503, 'INVENTORY_UNAVAILABLE', 'Inventory services are temporarily unavailable.');
            res.json(await stockSuggestions(_id));
            return;
        }
        if (!services.reportsReady?.()) throw new ApiError(503, 'REPORTS_UNAVAILABLE', 'Performance reports are temporarily unavailable.');
        const now = new Date();
        const to = now.toISOString().slice(0, 10);
        now.setUTCDate(now.getUTCDate() - days + 1);
        const from = now.toISOString().slice(0, 10);
        const { totals } = await merchantReport(_id, from, to);
        res.json({ kind: topic, from, to, rows: totals.map(row => {
            if (topic === 'orders') return { currency: row.currency, orders: row.orders, valueMinor: row.orderedMinor };
            if (topic === 'payments') return { currency: row.currency, captures: row.captures, valueMinor: row.capturedMinor };
            return { currency: row.currency, valueMinor: row.netMinor, grossMinor: row.earningsGrossMinor };
        }) });
    });

    router.post(path + '/listing-draft', async (req, res) => {
        const { _id } = await merchant(req);
        const { sku } = z.object({ sku: stockCode }).strict().parse(req.body);
        if (!services.provider) throw new ApiError(503, 'ASSISTANT_CONFIGURATION_REQUIRED', 'Listing generation requires an approved AI provider.');
        if (!services.catalogReady?.()) throw new ApiError(503, 'CATALOG_UNAVAILABLE', 'Catalog services are temporarily unavailable.');
        res.json(await draftListing(services.provider, _id, sku));
    });

    return router;
}
