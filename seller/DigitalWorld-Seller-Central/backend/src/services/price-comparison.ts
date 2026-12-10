import { randomUUID } from 'node:crypto';
import mongoose, { type Types } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { digest } from '../middleware/identity.js';
import { Variant } from '../models/inventory.js';
import { PriceObservation, PriceSearchControl } from '../models/price-comparison.js';
import { Product } from '../models/product.js';
import { currencies, productFields } from './catalog.js';
import type { PublishMerchantEvent } from './events.js';

export const priceSearch = z.object({
    sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{1,63}:[A-Z0-9][A-Z0-9._-]{1,63}$/),
    condition: z.enum(['new', 'refurbished']).default('new'),
}).strict();
type Search = z.infer<typeof priceSearch>;
const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

export function canonicalGtin(value: string) {
    if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value) || /^0+$/.test(value)) return;
    const digits = Array.from(value, Number).reverse();
    const sum = digits.reduce((total, digit, index) => total + digit * (index % 2 ? 3 : 1), 0);
    if (sum % 10 === 0) return value.padStart(14, '0');
}

const attributes = z.object({
    size: z.string().trim().min(1).max(40).optional(), color: z.string().trim().min(1).max(40).optional(),
    storageGb: z.number().int().positive().optional(), ramGb: z.number().int().positive().optional(),
});
const identitySchema = z.object({
    gtin: z.string().transform(canonicalGtin).pipe(z.string()), brand: z.string().trim().min(1).max(100),
    model: z.string().trim().min(1).max(200), attributes,
});
type Identity = z.infer<typeof identitySchema>;
const retailerUrl = z.url({ protocol: /^https$/ }).max(2048).refine(value => {
    const url = new URL(value);
    return !url.username && !url.password;
});
const providerOffer = identitySchema.extend({
    retailer: z.string().trim().min(1).max(120), sourceOfferId: z.string().trim().min(1).max(200).optional(),
    url: retailerUrl, priceMinor: z.number().int().positive().max(1_000_000_000),
    currency: currencies, condition: priceSearch.shape.condition.removeDefault(),
});
const providerResult = z.object({ observedAt: z.iso.datetime(), offers: z.array(z.unknown()).max(200) }).strict();

export type PriceProvider = {
    policy: { source: string; account: string; monthlyLimit: number; cacheSeconds: number; retentionSeconds: number };
    // Use independent structured product evidence for each offer. Search terms and titles alone are insufficient.
    search(target: Identity & { currency: string; condition: Search['condition'] }, signal: AbortSignal): Promise<unknown>;
};

export function approvedPricingProvider(provider: PriceProvider | undefined) {
    if (!provider) return;
    const policy = z.object({ source: z.string().trim().min(1).max(120), account: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
        monthlyLimit: z.number().int().positive().max(1_000_000), cacheSeconds: z.number().int().min(1).max(3600),
        retentionSeconds: z.number().int().min(1).max(2_592_000),
    }).strict().refine(input => input.retentionSeconds >= input.cacheSeconds).parse(provider.policy);
    return { policy, search: provider.search.bind(provider) };
}

export async function lookupPriceTarget(merchantId: Types.ObjectId, sku: string) {
    const variant = await Variant.findOne({ merchantId, sku, status: 'active' }).select('productId sku priceMinor currency barcode size color storageGb ramGb').lean();
    const product = variant && await Product.findOne({ merchantId, _id: variant.productId, status: { $ne: 'archived' } })
        .select('brand details.specs').lean();
    if (!variant || !product) throw new ApiError(404, 'PRICE_VARIANT_NOT_FOUND', 'Active merchant variant not found.');
    const specs = productFields.shape.specs.safeParse(product.details?.specs);
    const specification = (name: string) => specs.success
        ? [...new Set(specs.data.filter(spec => normalize(spec.name) === name).map(spec => normalize(spec.value)))] : [];
    const models = specification('model');
    const conditions = specification('condition');
    const merchantCondition = priceSearch.shape.condition.removeDefault().safeParse(conditions.length === 1 ? conditions[0] : undefined);
    const identity = identitySchema.safeParse({ gtin: variant.barcode, brand: product.brand, model: models.length === 1 ? models[0] : undefined,
        attributes: { size: variant.size || undefined, color: variant.color || undefined, storageGb: variant.storageGb ?? undefined, ramGb: variant.ramGb ?? undefined } });
    const currency = currencies.parse(variant.currency);
    return { variantId: variant._id, sku: variant.sku, merchantPriceMinor: variant.priceMinor, currency,
        identity: identity.success ? identity.data : undefined, merchantCondition: merchantCondition.success ? merchantCondition.data : null };
}

type Target = Awaited<ReturnType<typeof lookupPriceTarget>>;

function comparableOffers(values: unknown[], target: Identity & { currency: string; condition: Search['condition'] }) {
    const offers = values.flatMap(value => {
        const result = providerOffer.safeParse(value);
        if (!result.success) return [];
        const offer = result.data;
        if (offer.gtin !== target.gtin || normalize(offer.brand) !== normalize(target.brand) || normalize(offer.model) !== normalize(target.model)
            || offer.currency !== target.currency || offer.condition !== target.condition) return [];
        for (const key of ['size', 'color', 'storageGb', 'ramGb'] as const) {
            const expected = target.attributes[key];
            if (expected !== undefined && normalize(String(offer.attributes[key] ?? '')) !== normalize(String(expected))) return [];
        }
        const url = new URL(offer.url);
        url.hash = '';
        for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key)) url.searchParams.delete(key);
        url.searchParams.sort();
        return [{ retailer: offer.retailer, id: offer.sourceOfferId && normalize(offer.retailer) + '\0' + offer.sourceOfferId,
            url: url.href, priceMinor: offer.priceMinor }];
    });
    const evidence = new Map<string, number | null>();
    for (const offer of offers) {
        for (const key of [offer.url, offer.id]) {
            if (!key) continue;
            const prior = evidence.get(key);
            evidence.set(key, prior === undefined || prior === offer.priceMinor ? offer.priceMinor : null);
        }
    }
    const links = new Set<string>();
    const ids = new Set<string>();
    return offers.filter(offer => {
        const { id, url } = offer;
        if (evidence.get(url) === null || (id && evidence.get(id) === null)) return false;
        const repeated = links.has(url) || (id && ids.has(id));
        links.add(offer.url);
        if (id) ids.add(id);
        return !repeated;
    }).sort((a, b) => a.priceMinor - b.priceMinor || a.url.localeCompare(b.url))
        .slice(0, 25).map(({ retailer, url, priceMinor }) => ({ retailer, url, priceMinor }));
}

export function priceScope(merchantId: Types.ObjectId, target: Target, condition: Search['condition'], provider: PriceProvider) {
    return { merchantId, variantId: target.variantId, condition, identity: digest(JSON.stringify({
        source: provider.policy.source, account: provider.policy.account, cacheSeconds: provider.policy.cacheSeconds,
        retentionSeconds: provider.policy.retentionSeconds, product: target.identity, currency: target.currency,
    })) };
}

export async function readComparison(scope: ReturnType<typeof priceScope>) {
    const now = new Date();
    const results = await PriceObservation.find({ ...scope, expiresAt: { $gt: now } }).sort({ observedAt: -1 }).limit(30).lean();
    const latest = results[0];
    return {
        observedAt: latest?.observedAt ?? null,
        cacheUntil: latest?.cacheUntil ?? null,
        offers: latest && latest.cacheUntil > now ? latest.offers : [],
        history: results.flatMap(result => result.lowestMinor != null ? [{ observedAt: result.observedAt, lowestMinor: result.lowestMinor }] : []),
    };
}

const duplicate = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;

async function reserveSearch(policy: PriceProvider['policy'], now: Date) {
    const period = now.toISOString().slice(0, 7);
    const until = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1));
    const _id = digest('quota:' + policy.account + ':' + period);
    await PriceSearchControl.updateOne({ _id }, { $setOnInsert: { expiresAt: until, used: 0 } }, { upsert: true })
        .catch(error => { if (!duplicate(error)) throw error; });
    const charge = await PriceSearchControl.updateOne({ _id, used: { $lt: policy.monthlyLimit } }, { $inc: { used: 1 } });
    if (!charge.modifiedCount) throw new ApiError(429, 'PRICE_SEARCH_QUOTA', 'This workspace integration reached its monthly search budget.');
}

export async function searchPrices(merchantId: Types.ObjectId, target: Target, condition: Search['condition'], provider: PriceProvider, publish: PublishMerchantEvent) {
    if (!target.identity) throw new ApiError(422, 'PRICE_IDENTITY_REQUIRED', 'Save a valid variant GTIN, product brand, and Model specification first.');
    const scope = priceScope(merchantId, target, condition, provider);
    const now = new Date();
    const cached = await PriceObservation.exists({ ...scope, cacheUntil: { $gt: now } });
    if (cached) return readComparison(scope);

    const _id = digest('search:' + JSON.stringify(scope));
    const leaseToken = randomUUID();
    try {
        await PriceSearchControl.updateOne({ _id, expiresAt: { $lte: now } },
            { $set: { expiresAt: new Date(now.getTime() + 30_000), leaseToken } }, { upsert: true });
    } catch (error) {
        if (duplicate(error)) throw new ApiError(409, 'PRICE_SEARCH_BUSY', 'A search for this variant is already running.');
        throw error;
    }
    try {
        if (await PriceObservation.exists({ ...scope, cacheUntil: { $gt: new Date() } })) return readComparison(scope);
        await reserveSearch(provider.policy, new Date());
        const requested = { ...target.identity, currency: target.currency, condition };
        let response: z.infer<typeof providerResult>;
        try { response = providerResult.parse(await provider.search(requested, AbortSignal.timeout(10_000))); }
        catch { throw new ApiError(502, 'PRICE_PROVIDER_ERROR', 'The price provider did not return a valid result.'); }
        const observedAt = new Date(response.observedAt);
        const cacheUntil = new Date(observedAt.getTime() + provider.policy.cacheSeconds * 1000);
        const expiresAt = new Date(observedAt.getTime() + provider.policy.retentionSeconds * 1000);
        const completed = new Date();
        if (observedAt > completed || expiresAt <= completed) throw new ApiError(502, 'PRICE_PROVIDER_TIME', 'The provider timestamp is outside the approved retention window.');
        const offers = comparableOffers(response.offers, requested);
        const lowestMinor = offers[0]?.priceMinor;
        await mongoose.connection.transaction(async session => {
            const lock = await PriceSearchControl.deleteOne({ _id, leaseToken, expiresAt: { $gt: new Date() } }, { session });
            if (!lock.deletedCount) throw new ApiError(409, 'PRICE_SEARCH_EXPIRED', 'The search expired. Try again.');
            const previous = await PriceObservation.findOne({ ...scope, expiresAt: { $gt: completed } }).sort({ observedAt: -1 }).session(session).lean();
            if (previous && previous.observedAt >= observedAt) return;
            await PriceObservation.create([{ ...scope, currency: target.currency, observedAt, cacheUntil, expiresAt, offers, lowestMinor }], { session });
            if (previous?.lowestMinor != null && lowestMinor !== undefined && previous.lowestMinor !== lowestMinor) {
                await publish(merchantId, 'competitor.price.updated', target.variantId, session);
            }
        });
        return readComparison(scope);
    } finally {
        await PriceSearchControl.deleteOne({ _id, leaseToken }).catch(() => undefined);
    }
}
