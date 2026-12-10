import { z } from 'zod';

export const storefrontSchema = z.object({
    name: z.string(),
    slug: z.string(),
    description: z.string(),
    publicEmail: z.string(),
    shippingPolicy: z.string(),
    returnPolicy: z.string(),
    accent: z.string().regex(/^#[a-f\d]{6}$/i),
    assets: z.array(z.enum(['logo', 'banner'])),
});
export const storeSchema = storefrontSchema.extend({
    status: z.enum(['draft', 'published']),
    revision: z.number().int(),
});
export type Store = z.infer<typeof storeSchema>;
export type Storefront = z.infer<typeof storefrontSchema>;
