import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireAdmin, requireMerchant } from '../middleware/identity.js';
import { Merchant } from '../models/identity.js';
import { Variant } from '../models/inventory.js';
import { Balance } from '../models/inventory.js';
import { Product, ProductImage, productRecord } from '../models/product.js';
import { Store } from '../models/store.js';
import { categories, currencies, marketplace, objectId, productFields, productStatus, revision, stockCode } from '../services/catalog.js';
import { documentBytes, uploadInput } from '../services/onboarding.js';
import type { PublishMerchantEvent } from '../services/events.js';
import { auditAdmin, categorySetting, settingEnabled } from '../services/admin.js';

const editRoles = ['owner', 'manager'];
const listing = z.object({ details: productFields, revision });
const optionalMax = z.string().trim().max(100).optional();
const sort = {
    recent: { _id: -1 },
    name: { searchName: 1, _id: 1 },
    price: { priceMinor: 1, _id: 1 },
} as const;
const page = z.coerce.number().int().min(1).max(1000).default(1);
const filter = z.object({
    q: optionalMax, brand: optionalMax, category: optionalMax, marketplace: marketplace.optional(), status: productStatus.optional(),
    sort: z.enum(['recent', 'name', 'price']).default('recent'), currency: currencies.optional(), page,
}).strict();
const productNotFound = () => new ApiError(404, 'PRODUCT_NOT_FOUND', 'Listing not found.');
const productChanged = () => new ApiError(409, 'PRODUCT_CHANGED', 'Reload the listing before making further changes.');
const image = uploadInput.pick({ contents: true, revision: true }).extend({ mime: z.enum(['image/png', 'image/jpeg']) });
const escapeRegex = (value: string) => value.replace(/[-\\^$*+?.()|[\]{}]/g, '\\$&');
const detailsProjection = 'sku marketplace category status revision rejection details images createdAt updatedAt';

function duplicateSku(error: unknown): never {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ApiError(409, 'SKU_TAKEN', 'A listing with that SKU already exists for this merchant.');
    }
    throw error;
}

export function createCatalogRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    const base = '/merchants/:merchantId/products';
    const moderation = '/admin/products';
    const published = '/public/stores/:slug/products';
    for (const path of [base, moderation, published, '/catalog/options']) {
        router.use(path, (_req, res, next) => {
            res.set('Cache-Control', 'private, no-store');
            if (!ready()) return next(new ApiError(503, 'CATALOG_UNAVAILABLE', 'Catalog services are temporarily unavailable.'));
            next();
        }, browserWrites(env));
    }

    async function merchant(req: Request, roles?: string[]) {
        const { user } = await authenticate(req, env);
        const access = await requireMerchant(user._id, objectId.parse(req.params.merchantId), roles);
        if (roles && access.merchant.status !== 'approved') {
            throw new ApiError(403, 'APPROVAL_REQUIRED', 'Complete merchant approval before creating listings.');
        }
        return access;
    }

    async function admin(req: Request) {
        const { user } = await authenticate(req, env);
        requireAdmin(user.role);
        return user;
    }

    router.get('/catalog/options', (_req, res) => res.json({ categories, currencies: currencies.options }));

    router.get(base, async (req, res) => {
        const access = await merchant(req);
        const query = filter.parse(req.query);
        if (query.sort === 'price' && !query.currency) throw new ApiError(400, 'CURRENCY_REQUIRED', 'Select a currency to sort by price.');
        const selector = {
            merchantId: access.merchant._id,
            ...(query.marketplace && { marketplace: query.marketplace }),
            ...(query.status && { status: query.status }),
            ...(query.category && { category: query.category }),
            ...(query.brand && { brand: query.brand }),
            ...(query.currency && { currency: query.currency }),
            ...(query.q && { $or: [{ searchName: new RegExp('^' + escapeRegex(query.q.toLowerCase())) }, { sku: new RegExp('^' + escapeRegex(query.q.toUpperCase())) }] }),
        };
        const [items, total, brands] = await Promise.all([
            Product.find(selector).select(detailsProjection).sort(sort[query.sort]).skip((query.page - 1) * 25).limit(25).maxTimeMS(5000).lean(),
            Product.countDocuments(selector).maxTimeMS(5000),
            Product.aggregate<{ brand: string }>([
                { $match: { merchantId: access.merchant._id, brand: { $type: 'string', $ne: '' } } },
                { $group: { _id: '$brand' } }, { $sort: { _id: 1 } }, { $limit: 100 },
                { $project: { _id: 0, brand: '$_id' } },
            ]).option({ maxTimeMS: 5000 }),
        ]);
        res.json({ items, total, page: query.page, merchantStatus: access.merchant.status, role: access.membership.role, brands: brands.map(value => value.brand) });
    });

    router.get(base + '/export', async (req, res) => {
        const access = await merchant(req);
        const query = z.object({ page }).strict().parse(req.query);
        const rows = await Product.find({ merchantId: access.merchant._id }).select('details').sort({ _id: 1 }).skip((query.page - 1) * 100).limit(101).lean();
        res.attachment('products-page-' + query.page + '.json').json({
            products: rows.slice(0, 100).map(row => ({ ...productFields.parse(row.details), tryOn: null })),
            nextPage: rows.length > 100 ? query.page + 1 : null,
        });
    });

    router.post(base + '/import', async (req, res) => {
        const access = await merchant(req, editRoles);
        const { products } = z.object({ products: z.array(productFields).min(1).max(100) }).strict().parse(req.body);
        if (products.some(item => item.tryOn)) throw new ApiError(400, 'IMAGE_REQUIRED', 'Attach product images after importing drafts.');
        try {
            await mongoose.connection.transaction(async session => {
                await Product.insertMany(products.map(details => ({ ...productRecord(details), merchantId: access.merchant._id })), { session });
            });
        } catch (error) { duplicateSku(error); }
        res.status(201).json({ created: products.length });
    });

    router.post(base + '/bulk', async (req, res) => {
        const access = await merchant(req, editRoles);
        const data = z.object({
            action: z.enum(['archive', 'unpublish']),
            items: z.array(z.object({ id: objectId, revision }).strict()).min(1).max(100),
        }).strict().parse(req.body);
        if (data.action === 'unpublish' && access.membership.role !== 'owner') throw new ApiError(403, 'ROLE_REQUIRED', 'Only the owner can unpublish listings.');
        await mongoose.connection.transaction(async session => {
            for (const item of data.items) {
                const changed = await Product.updateOne({
                    _id: item.id, revision: item.revision, merchantId: access.merchant._id,
                    status: data.action === 'unpublish' ? 'published' : { $nin: access.membership.role === 'owner' ? ['archived'] : ['archived', 'published'] },
                }, { $set: { status: data.action === 'unpublish' ? 'approved' : 'archived' }, $inc: { revision: 1 } }, { session });
                if (!changed.modifiedCount) throw productChanged();
            }
        });
        res.status(204).end();
    });

    router.post(base, async (req, res) => {
        const access = await merchant(req, editRoles);
        const details = productFields.parse(req.body);
        if (details.tryOn) throw new ApiError(400, 'IMAGE_REQUIRED', 'Attach an eligible product image before configuring OpenWear.');
        try {
            const item = await Product.create({ ...productRecord(details), merchantId: access.merchant._id });
            res.status(201).json({ id: item._id });
        } catch (error) { duplicateSku(error); }
    });

    router.get(base + '/:productId', async (req, res) => {
        const access = await merchant(req);
        const item = await Product.findOne({ _id: objectId.parse(req.params.productId), merchantId: access.merchant._id }).select(detailsProjection).lean();
        if (!item) throw productNotFound();
        res.json({ item });
    });

    router.put(base + '/:productId', async (req, res) => {
        const access = await merchant(req, editRoles);
        const selector = { _id: objectId.parse(req.params.productId), merchantId: access.merchant._id };
        const { details, revision } = listing.parse(req.body);
        if (details.tryOn && !await Product.exists({ ...selector, images: details.tryOn.imageId })) {
            throw new ApiError(400, 'IMAGE_REQUIRED', 'Choose an image attached to this listing.');
        }
        if (await Variant.exists({
            productId: selector._id, merchantId: selector.merchantId,
            $or: [{ currency: { $ne: details.currency } }, ...(details.marketplace === 'FASHIONWORLD' ?
                [{ ramGb: { $ne: null } }, { storageGb: { $ne: null } }] : [])],
        })) {
            throw new ApiError(409, 'VARIANT_CONFLICT', 'Update existing variants before changing the product currency or marketplace.');
        }
        try {
            await mongoose.connection.transaction(async session => {
                const update = await Product.findOneAndUpdate({ ...selector, revision, status: 'draft' },
                    { $set: productRecord(details), $inc: { revision: 1 } }, { session });
                if (!update) throw productChanged();
                if (update.priceMinor !== details.priceMinor || update.currency !== details.currency) {
                    await publish(selector.merchantId, 'product.price.updated', update._id, session);
                }
            });
        } catch (error) { duplicateSku(error); }
        res.status(204).end();
    });

    router.post(base + '/:productId/duplicate', async (req, res) => {
        const access = await merchant(req, editRoles);
        const { sku } = z.object({ sku: stockCode }).strict().parse(req.body);
        const item = await Product.findOne({ _id: objectId.parse(req.params.productId), merchantId: access.merchant._id }).select('details').lean();
        if (!item) throw productNotFound();
        const details = productFields.parse({ ...item.details, sku, tryOn: null });
        try {
            const clone = await Product.create({ ...productRecord(details), merchantId: access.merchant._id });
            res.status(201).json({ id: clone._id });
        } catch (error) { duplicateSku(error); }
    });

    router.post(base + '/:productId/transition', async (req, res) => {
        const access = await merchant(req, editRoles);
        const actionInput = z.object({ action: z.enum(['submit', 'publish', 'unpublish', 'archive', 'restore', 'edit']), revision }).strict().parse(req.body);
        const { action } = actionInput;
        const selector = { _id: objectId.parse(req.params.productId), merchantId: access.merchant._id, revision: actionInput.revision };
        const item = await Product.findOne(selector).select(detailsProjection).lean();
        if (!item) throw productChanged();
        const transitions: Record<typeof action, [string[], string]> = {
            submit: [['draft'], 'pending'], publish: [['approved'], 'published'], unpublish: [['published'], 'approved'],
            archive: [['draft', 'pending', 'approved', 'published'], 'archived'],
            restore: [['archived'], 'draft'], edit: [['approved'], 'draft'],
        };
        const [allowed, status] = transitions[action];
        if (!allowed.includes(item.status)) throw productChanged();
        if ((action === 'publish' || item.status === 'published') && access.membership.role !== 'owner') {
            throw new ApiError(403, 'ROLE_REQUIRED', 'Only the owner can manage published listings.');
        }
        if (action === 'submit' && (!String(item.details.description || '').trim() || !item.images.length)) {
            throw new ApiError(400, 'PRODUCT_INCOMPLETE', 'Add a description and at least one product image before requesting approval.');
        }
        if ((action === 'submit' || action === 'publish') && !await settingEnabled(categorySetting(item.marketplace, item.category))) {
            throw new ApiError(409, 'CATEGORY_PAUSED', 'Submissions and publication for this category are temporarily paused.');
        }
        if (action === 'publish' && !await Store.exists({ merchantId: access.merchant._id, status: 'published' })) {
            throw new ApiError(403, 'STORE_REQUIRED', 'Publish your store before publishing its listings.');
        }
        const change = await Product.updateOne(selector, { $set: { status }, $unset: { rejection: 1 }, $inc: { revision: 1 } });
        if (!change.modifiedCount) throw productChanged();
        res.status(204).end();
    });

    router.post(base + '/:productId/images', async (req, res) => {
        const access = await merchant(req, editRoles);
        const productId = objectId.parse(req.params.productId);
        const input = image.parse(req.body);
        const bytes = documentBytes({ ...input, kind: 'business' });
        const result = await mongoose.connection.transaction(async session => {
            const [asset] = await ProductImage.create([{ merchantId: access.merchant._id, productId, mime: input.mime, bytes }], { session });
            const change = await Product.updateOne({
                _id: productId, merchantId: access.merchant._id, status: 'draft', revision: input.revision, 'images.7': { $exists: false },
            }, { $push: { images: asset._id }, $inc: { revision: 1 } }, { session });
            if (!change.modifiedCount) throw productChanged();
            return asset._id;
        });
        res.status(201).json({ id: result });
    });

    router.delete(base + '/:productId/images/:imageId', async (req, res) => {
        const access = await merchant(req, editRoles);
        const productId = objectId.parse(req.params.productId);
        const imageId = objectId.parse(req.params.imageId);
        const input = z.object({ revision }).strict().parse(req.body);
        await mongoose.connection.transaction(async session => {
            if (await Variant.exists({ merchantId: access.merchant._id, productId, imageId }).session(session)) {
                throw new ApiError(409, 'IMAGE_IN_USE', 'Remove this image from its variants before deleting it.');
            }
            const change = await Product.updateOne({
                _id: productId, merchantId: access.merchant._id, status: 'draft', revision: input.revision,
                images: imageId, 'details.tryOn.imageId': { $ne: imageId },
            }, { $pull: { images: imageId }, $inc: { revision: 1 } }, { session });
            if (!change.modifiedCount) throw productChanged();
            await ProductImage.deleteOne({ _id: imageId, merchantId: access.merchant._id, productId }, { session });
        });
        res.status(204).end();
    });

    router.get(base + '/:productId/images/:imageId', async (req, res) => {
        const access = await merchant(req);
        const asset = await ProductImage.findOne({
            _id: objectId.parse(req.params.imageId), productId: objectId.parse(req.params.productId), merchantId: access.merchant._id,
        });
        if (!asset) throw productNotFound();
        res.type(asset.mime).send(Buffer.from(asset.bytes));
    });

    router.get(moderation, async (req, res) => {
        await admin(req);
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const rows = await Product.find({ status: 'pending', ...(before && { _id: { $lt: before } }) })
            .sort({ _id: -1 }).select(detailsProjection + ' merchantId').limit(26).lean();
        res.json({ items: rows.slice(0, 25), next: rows.length > 25 ? rows[24]._id : null });
    });

    router.get(moderation + '/:productId/images/:imageId', async (req, res) => {
        await admin(req);
        const productId = objectId.parse(req.params.productId);
        const assetId = objectId.parse(req.params.imageId);
        if (!await Product.exists({ _id: productId, status: 'pending', images: assetId })) throw productNotFound();
        const asset = await ProductImage.findOne({ _id: assetId, productId });
        if (!asset) throw productNotFound();
        res.type(asset.mime).send(Buffer.from(asset.bytes));
    });

    router.post(moderation + '/:productId/decision', async (req, res) => {
        const user = await admin(req);
        const data = z.discriminatedUnion('decision', [
            z.object({ revision, decision: z.literal('approve') }).strict(),
            z.object({ revision, decision: z.literal('reject'), reason: z.string().trim().min(5).max(500) }).strict(),
        ]).parse(req.body);
        await mongoose.connection.transaction(async session => {
            const change = await Product.findOneAndUpdate({
                _id: objectId.parse(req.params.productId), status: 'pending', revision: data.revision,
            }, {
                $inc: { revision: 1 },
                ...(data.decision === 'approve' ? { $set: { status: 'approved' }, $unset: { rejection: 1 } }
                    : { $set: { status: 'draft', rejection: data.reason } }),
            }, { session });
            if (!change) throw productChanged();
            await auditAdmin('product_decision', user._id, res.locals.requestId, change.id, data.decision, session);
            await publish(change.merchantId, 'product.review.updated', change._id, session);
        });
        res.status(204).end();
    });

    async function publicMerchant(slug: unknown) {
        const value = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60).parse(slug);
        const storefront = await Store.findOne({ slug: value, status: 'published' }).select('merchantId').lean();
        if (!storefront || !await Merchant.exists({ _id: storefront.merchantId, status: 'approved' })) throw productNotFound();
        return storefront.merchantId;
    }

    router.get(published, async (req, res) => {
        const merchantId = await publicMerchant(req.params.slug);
        const query = z.object({ before: objectId.optional(), marketplace: marketplace.optional() }).strict().parse(req.query);
        const rows = await Product.find({
            merchantId, status: 'published', ...(query.marketplace && { marketplace: query.marketplace }), ...(query.before && { _id: { $lt: query.before } }),
        }).sort({ _id: -1 }).select('details images').limit(26).lean();
        const items = rows.slice(0, 25).map(row => ({ id: row._id, ...productFields.parse(row.details), images: row.images }));
        res.json({ items, next: rows.length > 25 ? rows[24]._id : null });
    });

    router.get(published + '/:productId/images/:imageId', async (req, res) => {
        const merchantId = await publicMerchant(req.params.slug);
        const productId = objectId.parse(req.params.productId);
        const imageId = objectId.parse(req.params.imageId);
        if (!await Product.exists({ merchantId, _id: productId, images: imageId, status: 'published' })) throw productNotFound();
        const asset = await ProductImage.findOne({ _id: imageId, merchantId, productId });
        if (!asset) throw productNotFound();
        res.type(asset.mime).send(Buffer.from(asset.bytes));
    });

    router.get(published + '/:productId/variants', async (req, res) => {
        const merchantId = await publicMerchant(req.params.slug);
        const productId = objectId.parse(req.params.productId);
        if (!await Product.exists({ merchantId, _id: productId, status: 'published' })) throw productNotFound();
        const { before } = z.object({ before: objectId.optional() }).strict().parse(req.query);
        const variants = await Variant.find({ merchantId, productId, status: 'active', ...(before && { _id: { $lt: before } }) })
            .select('sku size color storageGb ramGb priceMinor currency imageId').sort({ _id: -1 }).limit(51).lean();
        const page = variants.slice(0, 50);
        const available = await Balance.distinct('variantId', { merchantId, variantId: { $in: page.map(item => item._id) }, available: { $gt: 0 } });
        const inStock = new Set(available.map(id => id.toString()));
        res.json({
            items: page.map(({ _id, ...item }) => ({ ...item, id: _id, available: inStock.has(_id.toString()) })),
            next: variants.length > 50 ? variants[49]._id : null,
        });
    });

    return router;
}
