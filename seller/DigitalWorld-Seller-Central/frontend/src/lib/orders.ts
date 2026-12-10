import { z } from 'zod';

export const fulfillment = z.enum(['awaiting-acceptance', 'accepted', 'packed', 'shipped', 'delivered', 'cancelled', 'return-to-origin']);
export const payment = z.enum(['pending', 'due-on-delivery', 'paid', 'failed', 'refunded']);
export const orderSummary = z.object({
    _id: z.string(), marketplace: z.string(), externalOrderId: z.string(), currency: z.string(), totalMinor: z.number(),
    fulfillment, payment, paymentMethod: z.string(), revision: z.number(), createdAt: z.string(), reservationExpiresAt: z.string(),
});
export const orderPage = z.object({ items: z.array(orderSummary), next: z.string().nullable(), storefrontConfigured: z.boolean() });
export const orderDetail = orderSummary.extend({
    lines: z.array(z.object({ sku: z.string(), name: z.string(), quantity: z.number(), unitPriceMinor: z.number(), discountMinor: z.number().optional() })),
    discountMinor: z.number().optional(),
    promotion: z.object({ name: z.string() }).optional(),
    history: z.array(z.object({ state: fulfillment, at: z.string(), reason: z.string().optional() })),
    invoiceReference: z.string().optional(),
    recipient: z.object({ name: z.string(), phone: z.string(), line: z.string(), city: z.string(), state: z.string(), postalCode: z.string(), country: z.string() }).optional(),
});
export const stateLabel = (value: string) => value.replaceAll('-', ' ');
