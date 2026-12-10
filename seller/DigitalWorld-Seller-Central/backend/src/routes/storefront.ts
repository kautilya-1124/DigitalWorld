import { Router } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { digest } from '../middleware/identity.js';
import { storefrontAuthentication } from '../middleware/storefront.js';
import { Product } from '../models/product.js';
import { marketplace, objectId } from '../services/catalog.js';
import { catalogFeed, checkoutReference, checkoutStatus, publishedMerchant, recordReview, reviewInput, reviewSummary } from '../services/storefront.js';

export function storefrontEntryPoints(env: Env) {
    return { version: 1,
        merchantLogin: new URL('/auth/login', env.FRONTEND_ORIGIN).href,
        startSelling: new URL('/auth/register', env.FRONTEND_ORIGIN).href,
    };
}

export function createStorefrontRouter(env: Env, ready: {
    catalog?: () => boolean; orders?: () => boolean; payments?: () => boolean;
    shipping?: () => boolean; returns?: () => boolean; reviews?: () => boolean;
}) {
    const router = Router();
    const verify = storefrontAuthentication(env.STOREFRONT_INTEGRATION_TOKEN);
    const catalogQuery = z.object({ marketplace, before: objectId.optional() }).strict();
    const slugInput = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60);
    const unavailable = () => new ApiError(503, 'REVIEWS_UNAVAILABLE', 'Product ratings are temporarily unavailable.');

    router.get('/integrations/catalog', async (req, res) => {
        verify(req.get('authorization'));
        if (!ready.catalog?.()) throw new ApiError(503, 'CATALOG_UNAVAILABLE', 'Catalog services are temporarily unavailable.');
        const input = catalogQuery.parse(req.query);
        res.json(await catalogFeed(input.marketplace, input.before));
    });

    // The storefront checks customer ownership of the exact checkout before using the service credential.
    router.get('/integrations/orders/status', async (req, res) => {
        verify(req.get('authorization'));
        if (!ready.orders?.()) throw new ApiError(503, 'ORDERS_UNAVAILABLE', 'Order services are temporarily unavailable.');
        const reference = checkoutReference.parse(req.query);
        const data = await checkoutStatus(reference, {
            payments: Boolean(ready.payments?.()), shipping: Boolean(ready.shipping?.()), returns: Boolean(ready.returns?.()),
        });
        const encoded = JSON.stringify(data);
        res.set('ETag', '"' + digest(encoded) + '"').type('application/json').send(encoded);
    });

    router.post('/integrations/reviews', async (req, res) => {
        verify(req.get('authorization'));
        if (!ready.reviews?.()) throw unavailable();
        if (!req.is('application/json')) throw new ApiError(415, 'JSON_REQUIRED', 'Send an application/json body.');
        const result = await recordReview(reviewInput.parse(req.body));
        res.status(result.replay ? 200 : 201).json({ version: 1, ...result });
    });

    router.get('/public/stores/:slug/products/:productId/reviews', async (req, res) => {
        if (!ready.catalog?.() || !ready.reviews?.()) throw unavailable();
        const merchantId = await publishedMerchant(slugInput.parse(req.params.slug));
        const productId = objectId.parse(req.params.productId);
        if (!await Product.exists({ _id: productId, merchantId, status: 'published' })) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Listing not found.');
        res.json(await reviewSummary(merchantId, productId));
    });
    return router;
}
