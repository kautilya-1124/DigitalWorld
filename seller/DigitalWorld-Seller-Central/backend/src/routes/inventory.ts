import { Router, type Request } from 'express';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, browserWrites, requireMerchant } from '../middleware/identity.js';
import { Adjustment, Balance, Variant, Warehouse } from '../models/inventory.js';
import { Product } from '../models/product.js';
import { currencies, objectId, revision, stockCode } from '../services/catalog.js';
import { adjustStock, stockInstruction } from '../services/inventory.js';
import type { PublishMerchantEvent } from '../services/events.js';

const title = z.string().trim().min(2).max(160);
const variantFields = z.object({
    barcode: z.string().regex(/^\d{8,14}$/).nullable().default(null),
    size: z.string().trim().max(40).default(''),
    color: z.string().trim().max(40).default(''),
    storageGb: z.number().int().min(1).max(32768).nullable().default(null),
    ramGb: z.number().int().min(1).max(1024).nullable().default(null),
    priceMinor: z.number().int().min(0).max(1_000_000_000),
    currency: currencies,
    imageId: objectId.nullable().default(null),
    status: z.enum(['active', 'inactive']).default('active'),
});
const warehouseFields = z.object({
    code: stockCode, name: title, address: z.object({ line: title, city: title, state: title, postalCode: z.string().regex(/^\d{6}$/) }).strict(),
}).strict();
const cursor = z.object({ before: objectId.optional() }).strict();
const writer = ['owner', 'manager'];
const notFound = () => new ApiError(404, 'INVENTORY_NOT_FOUND', 'Product, variant, or warehouse not found.');

function duplicate(error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ApiError(409, 'CODE_IN_USE', 'That code is already in use in this workspace.');
    }
    throw error;
}

export function createInventoryRouter(env: Env, ready: () => boolean, publish: PublishMerchantEvent) {
    const router = Router();
    const base = '/merchants/:merchantId/inventory';
    const variants = '/merchants/:merchantId/products/:productId/variants';
    router.use([base, variants], (_req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        if (!ready()) return next(new ApiError(503, 'INVENTORY_UNAVAILABLE', 'Inventory services are temporarily unavailable.'));
        next();
    }, browserWrites(env));

    async function access(req: Request, editing = false) {
        const { user } = await authenticate(req, env);
        const membership = await requireMerchant(user._id, objectId.parse(req.params.merchantId), editing ? writer : undefined);
        if (editing && membership.merchant.status !== 'approved') {
            throw new ApiError(403, 'APPROVAL_REQUIRED', 'Complete merchant approval before adjusting inventory.');
        }
        return { user, ...membership };
    }

    router.get(base + '/warehouses', async (req, res) => {
        const { merchant } = await access(req);
        const { before } = cursor.parse(req.query);
        const items = await Warehouse.find({ merchantId: merchant._id, ...(before && { _id: { $lt: before } }) })
            .sort({ _id: -1 }).limit(51).lean();
        res.json({ items: items.slice(0, 50), next: items.length > 50 ? items[49]._id : null });
    });

    router.post(base + '/warehouses', async (req, res) => {
        const { merchant } = await access(req, true);
        const fields = warehouseFields.parse(req.body);
        try {
            const location = await Warehouse.create({ ...fields, merchantId: merchant._id });
            res.status(201).json({ id: location._id });
        } catch (error) { duplicate(error); }
    });

    router.put(base + '/warehouses/:warehouseId', async (req, res) => {
        const { merchant } = await access(req, true);
        const fields = warehouseFields.parse(req.body);
        try {
            const update = await Warehouse.updateOne({ _id: objectId.parse(req.params.warehouseId), merchantId: merchant._id },
                { $set: fields });
            if (!update.matchedCount) throw notFound();
            res.status(204).end();
        } catch (error) { duplicate(error); }
    });

    router.get(variants, async (req, res) => {
        const { merchant } = await access(req);
        const productId = objectId.parse(req.params.productId);
        if (!await Product.exists({ merchantId: merchant._id, _id: productId })) throw notFound();
        const { before } = cursor.parse(req.query);
        const items = await Variant.find({ merchantId: merchant._id, productId, ...(before && { _id: { $lt: before } }) })
            .sort({ _id: -1 }).limit(51).lean();
        res.json({ items: items.slice(0, 50), next: items.length > 50 ? items[49]._id : null });
    });

    async function productForVariant(req: Request, fields: z.infer<typeof variantFields>) {
        const { merchant } = await access(req, true);
        const productId = objectId.parse(req.params.productId);
        const product = await Product.findOne({ _id: productId, merchantId: merchant._id, status: { $ne: 'archived' } })
            .select('marketplace sku images currency revision').lean();
        if (!product) throw notFound();
        if (product.marketplace === 'FASHIONWORLD' && (fields.ramGb || fields.storageGb)) {
            throw new ApiError(400, 'VARIANT_ATTRIBUTES', 'Storage and RAM apply to DigitalWorld items.');
        }
        if (fields.currency !== product.currency) throw new ApiError(400, 'VARIANT_CURRENCY', 'Use the parent product currency.');
        if (fields.imageId && !product.images.some(value => value.toString() === fields.imageId)) {
            throw new ApiError(400, 'IMAGE_REQUIRED', 'Select an image attached to the parent product.');
        }
        return { merchantId: merchant._id, productId, sku: product.sku, productRevision: product.revision };
    }

    async function lockParent(parent: { merchantId: Types.ObjectId; productId: string; productRevision: number }, session: ClientSession) {
        const updated = await Product.updateOne(
            { _id: parent.productId, merchantId: parent.merchantId, revision: parent.productRevision },
            { $inc: { revision: 1 } },
            { session },
        );
        if (!updated.modifiedCount) throw new ApiError(409, 'PRODUCT_CHANGED', 'Reload the product before updating its variants.');
    }

    router.post(variants, async (req, res) => {
        const { code, ...fields } = variantFields.extend({ code: stockCode }).strict().parse(req.body);
        const parent = await productForVariant(req, fields);
        const { merchantId, productId, sku } = parent;
        try {
            const variant = await mongoose.connection.transaction(async session => {
                await lockParent(parent, session);
                const [record] = await Variant.create([{ ...fields, merchantId, productId, sku: sku + ':' + code }], { session });
                return record;
            });
            res.status(201).json({ id: variant._id, sku: variant.sku });
        } catch (error) { duplicate(error); }
    });

    router.put(variants + '/:variantId', async (req, res) => {
        const { revision: expected, ...fields } = variantFields.extend({ revision }).strict().parse(req.body);
        const parent = await productForVariant(req, fields);
        const { merchantId, productId } = parent;
        await mongoose.connection.transaction(async session => {
            await lockParent(parent, session);
            const changed = await Variant.updateOne(
                { _id: objectId.parse(req.params.variantId), merchantId, productId, revision: expected },
                { $set: fields, $inc: { revision: 1 } },
                { session },
            );
            if (!changed.modifiedCount) throw new ApiError(409, 'VARIANT_CHANGED', 'Reload the variant before making further changes.');
        });
        res.status(204).end();
    });

    router.get(base, async (req, res) => {
        const { merchant, membership } = await access(req);
        const query = z.object({ before: objectId.optional(), warehouseId: objectId.optional(), variantId: objectId.optional() }).strict().parse(req.query);
        const rows = await Balance.find({
            merchantId: merchant._id, ...(query.before && { _id: { $lt: query.before } }),
            ...(query.warehouseId && { warehouseId: query.warehouseId }), ...(query.variantId && { variantId: query.variantId }),
        }).sort({ _id: -1 }).limit(51).lean();
        const visible = rows.slice(0, 50);
        const [stockUnits, locations] = await Promise.all([
            Variant.find({ _id: { $in: visible.map(row => row.variantId) }, merchantId: merchant._id }).select('sku').lean(),
            Warehouse.find({ _id: { $in: visible.map(row => row.warehouseId) }, merchantId: merchant._id }).select('name').lean(),
        ]);
        const skus = new Map(stockUnits.map(item => [item._id.toString(), item.sku]));
        const names = new Map(locations.map(item => [item._id.toString(), item.name]));
        const items = visible.map(row => ({
            ...row, sku: skus.get(row.variantId.toString()) ?? '', warehouse: names.get(row.warehouseId.toString()) ?? '',
            alert: row.available === 0 ? 'out-of-stock' : row.available <= row.lowThreshold ? 'low-stock' : null,
        }));
        res.json({ items, next: rows.length > 50 ? rows[49]._id : null, merchantStatus: merchant.status, role: membership.role });
    });

    router.get(base + '/variants', async (req, res) => {
        const { merchant } = await access(req);
        const query = z.object({ sku: z.string().trim().max(130).optional(), before: objectId.optional() }).strict().parse(req.query);
        const rows = await Variant.find({
            merchantId: merchant._id, ...(query.sku && { sku: query.sku.toUpperCase() }), ...(query.before && { _id: { $lt: query.before } }),
        }).select('sku status').sort({ _id: -1 }).limit(51).lean();
        res.json({ items: rows.slice(0, 50), next: rows.length > 50 ? rows[49]._id : null });
    });

    router.post(base + '/adjustments', async (req, res) => {
        const { merchant, user } = await access(req, true);
        await adjustStock(merchant._id, user._id, [stockInstruction.parse(req.body)], publish);
        res.status(204).end();
    });

    router.post(base + '/import', async (req, res) => {
        const { merchant, user } = await access(req, true);
        const result = z.object({ adjustments: z.array(stockInstruction).min(1).max(100) }).strict().parse(req.body);
        await adjustStock(merchant._id, user._id, result.adjustments, publish);
        res.status(204).end();
    });

    router.get(base + '/adjustments', async (req, res) => {
        const { merchant } = await access(req);
        const { before } = cursor.parse(req.query);
        const records = await Adjustment.find({ merchantId: merchant._id, ...(before && { _id: { $lt: before } }) })
            .sort({ _id: -1 }).limit(51).select('action quantity note variantId warehouseId createdAt').lean();
        res.json({ items: records.slice(0, 50), next: records.length > 50 ? records[49]._id : null });
    });

    router.get(base + '/export', async (req, res) => {
        const { merchant } = await access(req);
        const { before } = cursor.parse(req.query);
        const records = await Balance.find({ merchantId: merchant._id, ...(before && { _id: { $lt: before } }) })
            .sort({ _id: -1 }).limit(101).select('variantId warehouseId available reserved sold damaged lowThreshold').lean();
        res.attachment('inventory-balances.json').json({ balances: records.slice(0, 100), next: records.length > 100 ? records[99]._id : null });
    });

    return router;
}
