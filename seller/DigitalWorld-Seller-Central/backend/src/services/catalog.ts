import { z } from 'zod';

export const categories = {
    DIGITALWORLD: ['smartphones', 'laptops', 'computers', 'tablets', 'cameras', 'gaming', 'headphones', 'smartwatches', 'electronics', 'accessories'],
    FASHIONWORLD: ['men', 'women', 'kids', 'clothing', 'footwear', 'fashion-accessories'],
} as const;

export const marketplace = z.enum(['DIGITALWORLD', 'FASHIONWORLD']);
export const currencies = z.enum(['INR', 'USD', 'EUR', 'GBP']);
export const stockCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{1,63}$/);
export const objectId = z.string().regex(/^[a-f\d]{24}$/i);
export const revision = z.number().int().nonnegative();
export const productStatus = z.enum(['draft', 'pending', 'approved', 'published', 'archived']);
const bounded = (max: number) => z.string().trim().max(max);
const dimension = z.number().int().min(1).max(100_000);

export const productFields = z.object({
    name: z.string().trim().min(2).max(200),
    sku: stockCode,
    marketplace,
    category: z.string().min(2).max(40),
    brand: bounded(100).default(''),
    description: bounded(20_000).default(''),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    specs: z.array(z.object({ name: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(200) }).strict()).max(40).default([]),
    priceMinor: z.number().int().min(0).max(1_000_000_000),
    currency: currencies,
    warranty: bounded(500).default(''),
    taxCode: bounded(32).default(''),
    seoTitle: bounded(70).default(''),
    seoDescription: bounded(160).default(''),
    weightGrams: dimension.nullable().default(null),
    dimensionsMm: z.object({ length: dimension, width: dimension, height: dimension }).strict().nullable().default(null),
    tryOn: z.object({
        channel: z.literal('OPENWEAR'),
        garmentCategory: z.enum(['tops', 'bottoms', 'dresses', 'outerwear']),
        imageId: objectId,
    }).strict().nullable().default(null),
}).strict().superRefine((value, context) => {
    const options: readonly string[] = categories[value.marketplace];
    if (!options.includes(value.category)) context.addIssue({ code: 'custom', path: ['category'] });
    if (value.tryOn && (value.marketplace !== 'FASHIONWORLD' || ['footwear', 'fashion-accessories'].includes(value.category))) {
        context.addIssue({ code: 'custom', path: ['tryOn'] });
    }
});

export type ProductFields = z.infer<typeof productFields>;
