import { Router, type Request } from 'express';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { objectId } from '../services/catalog.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { approvedPricingProvider, lookupPriceTarget, priceScope, priceSearch, readComparison, searchPrices, type PriceProvider } from '../services/price-comparison.js';

export function createPriceComparisonRouter(env: Env, services: {
    inventoryReady?: () => boolean; storageReady?: () => boolean; provider?: PriceProvider; publish: PublishMerchantEvent;
}) {
    const router = Router();
    const path = '/merchants/:merchantId/price-comparison';
    const provider = approvedPricingProvider(services.provider);
    router.use(path, (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, browserWrites(env));

    async function merchant(req: Request) {
        const { user } = await authenticate(req, env);
        return (await requireMerchant(user._id, objectId.parse(req.params.merchantId), ['owner', 'manager'])).merchant;
    }
    const capability = () => ({ source: provider?.policy.source ?? null,
        status: !provider ? 'configuration-required' : services.storageReady?.() ? 'ready' : 'storage-unavailable' });
    const targetUnavailable = () => new ApiError(503, 'INVENTORY_UNAVAILABLE', 'Inventory services are temporarily unavailable.');

    async function comparison(req: Request, refresh: boolean) {
        const { _id } = await merchant(req);
        if (!services.inventoryReady?.()) throw targetUnavailable();
        const query = priceSearch.parse(refresh ? req.body : req.query);
        const state = capability();
        const target = await lookupPriceTarget(_id, query.sku);
        const result = { sku: target.sku, currency: target.currency, merchantPriceMinor: target.merchantPriceMinor,
            merchantCondition: target.merchantCondition, condition: query.condition, identityReady: Boolean(target.identity), ...state };
        if (refresh && (!provider || state.status !== 'ready')) {
            throw new ApiError(503, provider ? 'PRICE_STORAGE_UNAVAILABLE' : 'PRICE_PROVIDER_REQUIRED',
                provider ? 'Price comparison storage is temporarily unavailable.' : 'Price searches require an approved offer provider.');
        }
        if (!provider || state.status !== 'ready' || (!target.identity && !refresh)) return { ...result, comparison: null, priceReference: null };
        const data = refresh ? await searchPrices(_id, target, query.condition, provider, services.publish)
            : await readComparison(priceScope(_id, target, query.condition, provider));
        const lowest = data.offers[0]?.priceMinor;
        const priceReference = lowest !== undefined && target.merchantCondition === query.condition ? {
            lowestMinor: lowest, differenceMinor: target.merchantPriceMinor - lowest,
        } : null;
        return { ...result, comparison: data, priceReference };
    }

    router.get(path, async (req, res) => { await merchant(req); res.json(capability()); });
    router.get(path + '/variant', async (req, res) => { res.json(await comparison(req, false)); });
    router.post(path + '/search', async (req, res) => { res.json(await comparison(req, true)); });
    return router;
}
