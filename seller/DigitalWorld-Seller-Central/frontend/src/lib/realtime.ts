import { z } from 'zod';

export const sellerRefresh = 'seller:data-refresh';
export const merchantEvent = z.object({
    id: z.string(), merchantId: z.string(), type: z.string(), subjectId: z.string(),
    createdAt: z.string(), version: z.literal(1),
});
export type MerchantEvent = z.infer<typeof merchantEvent>;
