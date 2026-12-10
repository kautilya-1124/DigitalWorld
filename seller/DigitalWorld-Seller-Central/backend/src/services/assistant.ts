import type { Types } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { Balance, Variant, Warehouse } from '../models/inventory.js';
import { Product } from '../models/product.js';
import { categories, marketplace } from './catalog.js';

const listingFacts = z.object({
    name: z.string().max(200), brand: z.string().max(100).optional(),
    marketplace, category: z.string().max(40),
});
const listingDraft = z.object({
    title: z.string().trim().min(2).max(200), description: z.string().trim().min(2).max(20_000),
    seoTitle: z.string().trim().min(2).max(70), seoDescription: z.string().trim().min(2).max(160), category: z.string(),
}).strict();

// Only wire an adapter after approval of its provider and the catalog fields it may receive.
// Catalog text is untrusted input. Adapters must treat it as data and ground drafts in these facts.
export type AssistantProvider = {
    draftListing(facts: z.infer<typeof listingFacts>, allowedCategories: readonly string[], signal: AbortSignal): Promise<unknown>;
};

export async function draftListing(provider: AssistantProvider, merchantId: Types.ObjectId, sku: string) {
    const product = await Product.findOne({ merchantId, sku, status: { $ne: 'archived' } })
        .select('details.name brand marketplace category').lean();
    if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Listing not found.');
    const facts = listingFacts.parse({ name: product.details.name, brand: product.brand, marketplace: product.marketplace, category: product.category });
    const allowed = categories[facts.marketplace];
    const signal = AbortSignal.timeout(10_000);
    const draft = await provider.draftListing(facts, allowed, signal).then(value => listingDraft.safeParse(value)).catch(() => undefined);
    if (!draft?.success || !(allowed as readonly string[]).includes(draft.data.category)) {
        throw new ApiError(502, 'ASSISTANT_PROVIDER_ERROR', 'A valid draft could not be generated. Try again later.');
    }
    return draft.data;
}

type StockRow = { sku: string; warehouse: string; available: number; lowThreshold: number };
export async function stockSuggestions(merchantId: Types.ObjectId) {
    const rows = await Balance.aggregate<StockRow>([
        { $match: { merchantId, $expr: { $lte: ['$available', '$lowThreshold'] } } },
        { $lookup: { from: Variant.collection.name, localField: 'variantId', foreignField: '_id',
            pipeline: [{ $match: { merchantId, status: 'active' } }, { $project: { sku: 1, productId: 1 } }], as: 'variant' } },
        { $unwind: '$variant' },
        { $lookup: { from: Product.collection.name, localField: 'variant.productId', foreignField: '_id',
            pipeline: [{ $match: { merchantId, status: 'published' } }, { $project: { _id: 1 } }], as: 'listing' } },
        { $unwind: '$listing' },
        { $lookup: { from: Warehouse.collection.name, localField: 'warehouseId', foreignField: '_id',
            pipeline: [{ $match: { merchantId } }, { $project: { code: 1 } }], as: 'warehouse' } },
        { $unwind: '$warehouse' },
        { $sort: { available: 1, _id: 1 } }, { $limit: 21 },
        { $project: { _id: 0, sku: '$variant.sku', warehouse: '$warehouse.code', available: 1, lowThreshold: 1 } },
    ]).option({ maxTimeMS: 8000 });
    return { kind: 'stock' as const, more: rows.length > 20, rows: rows.slice(0, 20) };
}

export const assistantQuestion = z.object({ question: z.string().trim().min(2).max(160) }).strict();
type Topic = 'stock' | 'orders' | 'payments' | 'settlements' | 'publish' | 'returns' | 'promotions';
const phrases = new Map<string, Topic>([
    ['which items are low on stock', 'stock'], ['low stock', 'stock'], ['what should i restock', 'stock'],
    ['how many orders did i receive', 'orders'], ['sales summary', 'orders'], ['sales', 'orders'],
    ['how much was captured', 'payments'], ['payments', 'payments'],
    ['what are my posted earnings', 'settlements'], ['settlements', 'settlements'],
    ['how do i publish a product', 'publish'], ['publish a product', 'publish'],
    ['how do i handle a return', 'returns'], ['returns', 'returns'],
    ['how do i create a coupon', 'promotions'], ['create a coupon', 'promotions'],
]);

export function assistantTopic(question: string) {
    const [phrase, days] = /^(.+?)(?: (?:in the )?last (7|30|90) days)?$/.exec(question.toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' '))?.slice(1) ?? [];
    const topic = phrases.get(phrase);
    if (!topic || (days && topic !== 'orders' && topic !== 'payments' && topic !== 'settlements')) {
        throw new ApiError(422, 'ASSISTANT_QUESTION_UNSUPPORTED', 'Choose a supported question. Sales, payments, and settlements accept a 7, 30, or 90 day period.');
    }
    return { topic, days: Number(days ?? 30) };
}

export const assistantHelp = {
    publish: { path: '/dashboard/products', heading: 'Publish a product', steps: ['Create a draft with a description and at least one image, then submit it for review.',
        'After approval, the merchant owner can publish the listing from Products once the store is published.'] },
    returns: { path: '/dashboard/orders', heading: 'Review a return', steps: ['Open the seller order and review its return case.',
        'Record the decision and receipt when applicable. Verified provider refunds appear through payment reconciliation.'] },
    promotions: { path: '/dashboard/marketing', heading: 'Create a coupon', steps: ['Create a discount campaign with a coupon code in Marketing.',
        'Set the eligibility rules and schedule, then enable the campaign.'] },
} as const;
