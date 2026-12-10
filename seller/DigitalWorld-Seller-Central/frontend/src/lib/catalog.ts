import { z } from 'zod';

export const productStatus = z.enum(['draft', 'pending', 'approved', 'published', 'archived']);
export const marketplace = z.enum(['DIGITALWORLD', 'FASHIONWORLD']);
export const productData = z.object({
    name: z.string(), sku: z.string(), marketplace, category: z.string(), priceMinor: z.number().int(), currency: z.string(),
    brand: z.string().default(''), description: z.string().default(''), tags: z.array(z.string()).default([]),
    specs: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
    warranty: z.string().default(''), taxCode: z.string().default(''), seoTitle: z.string().default(''), seoDescription: z.string().default(''),
    weightGrams: z.number().nullable().default(null),
    dimensionsMm: z.object({ length: z.number(), width: z.number(), height: z.number() }).nullable().default(null),
    tryOn: z.object({ channel: z.literal('OPENWEAR'), garmentCategory: z.enum(['tops', 'bottoms', 'dresses', 'outerwear']), imageId: z.string() }).nullable().default(null),
});
export const listing = z.object({
    _id: z.string(), status: productStatus, revision: z.number().int(), rejection: z.string().optional(),
    images: z.array(z.string()), details: productData,
});
export const optionsSchema = z.object({
    categories: z.object({ DIGITALWORLD: z.array(z.string()), FASHIONWORLD: z.array(z.string()) }),
    currencies: z.array(z.string()),
});
export type ProductData = z.infer<typeof productData>;
export type Listing = z.infer<typeof listing>;
export type CatalogOptions = z.infer<typeof optionsSchema>;

export const newProduct: ProductData = {
    name: '', sku: '', marketplace: 'DIGITALWORLD', category: '', priceMinor: 0, currency: 'INR',
    brand: '', description: '', tags: [], specs: [], warranty: '', taxCode: '', seoTitle: '', seoDescription: '',
    weightGrams: null, dimensionsMm: null, tryOn: null,
};

export function displayPrice(priceMinor: number, currency: string) {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(priceMinor / 100);
}

const exactFormatters = new Map<string, Intl.NumberFormat>();

export function displayExactPrice(minor: string, currency: string, locale?: string) {
    const key = (locale ?? '') + ':' + currency;
    let formatter = exactFormatters.get(key);
    if (!formatter) {
        formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
        exactFormatters.set(key, formatter);
    }
    const negative = minor.startsWith('-');
    const digits = (negative ? minor.slice(1) : minor).padStart(3, '0');
    const units = BigInt(digits.slice(0, -2));
    return formatter.formatToParts(negative ? units ? -units : -0 : units)
        .map(part => part.type === 'fraction' ? digits.slice(-2) : part.value).join('');
}
