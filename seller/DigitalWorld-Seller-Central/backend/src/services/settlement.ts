import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { currencies } from './catalog.js';

const minor = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const basisPoints = z.number().int().min(0).max(10_000);
const rules = z.object({
    marketplaceBps: basisPoints,
    categoryBps: z.record(z.string(), basisPoints),
    merchantBps: basisPoints.optional(),
}).strict();
const input = z.object({
    currency: currencies,
    lines: z.array(z.object({ category: z.string().min(1), grossMinor: minor }).strict()).min(1).max(50),
    transactionFeeMinor: minor,
    shippingDeductionMinor: minor,
    policy: rules,
}).strict();

function safeMinor(value: bigint) {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new ApiError(422, 'SETTLEMENT_LIMIT', 'Settlement exceeds the supported monetary range.');
    }
    return Number(value);
}

export function calculateSettlement(value: z.input<typeof input>) {
    const data = input.parse(value);
    let gross = 0n;
    let commission = 0n;
    for (const line of data.lines) {
        const amount = BigInt(line.grossMinor);
        const bps = data.policy.merchantBps ?? (Object.hasOwn(data.policy.categoryBps, line.category)
            ? data.policy.categoryBps[line.category] : data.policy.marketplaceBps);
        gross += amount;
        commission += (amount * BigInt(bps) + 5000n) / 10000n;
    }
    const net = gross - commission - BigInt(data.transactionFeeMinor) - BigInt(data.shippingDeductionMinor);
    return {
        currency: data.currency,
        grossMinor: safeMinor(gross),
        commissionMinor: safeMinor(commission),
        transactionFeeMinor: data.transactionFeeMinor,
        shippingDeductionMinor: data.shippingDeductionMinor,
        netMinor: safeMinor(net),
    };
}
