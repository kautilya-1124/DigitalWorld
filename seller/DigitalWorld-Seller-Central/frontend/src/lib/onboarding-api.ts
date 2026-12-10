import { z } from 'zod';

export const applicationSchema = z.object({
    status: z.enum(['draft', 'submitted', 'approved', 'rejected']),
    revision: z.number().int(),
    draft: z.record(z.string(), z.unknown()),
    documentKinds: z.array(z.string()),
    history: z.array(z.object({ status: z.string(), at: z.string(), reason: z.string().optional() })),
    terms: z.object({ url: z.url(), version: z.string() }),
});

export type Application = z.infer<typeof applicationSchema>;
export const merchantOnboarding = (merchantId: string) => '/merchants/' + encodeURIComponent(merchantId) + '/onboarding';

