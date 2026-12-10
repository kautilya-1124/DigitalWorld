import type { z } from 'zod';
import type { recipientSchema } from './orders.js';

export type ShippingAddress = z.infer<typeof recipientSchema>;

export interface ShippingProvider {
    book(input: {
        reference: string;
        idempotencyKey: string;
        pickup: ShippingAddress;
        recipient: ShippingAddress;
        parcels: { weightGrams: number; lengthMm: number; widthMm: number; heightMm: number }[];
    }): Promise<{ providerReference: string; courier: string; trackingNumber: string }>;
    readLabel(providerReference: string): Promise<{ mime: 'application/pdf'; bytes: Buffer }>;
    track(providerReference: string): Promise<{ status: 'created' | 'in-transit' | 'delivered' | 'failed' | 'returning' | 'returned'; at: Date }>;
}
