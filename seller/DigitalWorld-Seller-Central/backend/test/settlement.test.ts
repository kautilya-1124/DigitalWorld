import { expect, it } from 'vitest';
import { calculateSettlement } from '../src/services/settlement.js';

const input = {
    currency: 'INR' as const,
    lines: [{ category: 'electronics', grossMinor: 550 }, { category: 'tablets', grossMinor: 1000 }],
    transactionFeeMinor: 20,
    shippingDeductionMinor: 30,
    policy: { marketplaceBps: 1000, categoryBps: { electronics: 500 } },
};

it('calculates commission and deductions in integer minor units', () => {
    expect(calculateSettlement(input)).toMatchObject({ grossMinor: 1550, commissionMinor: 128, netMinor: 1372 });
    expect(calculateSettlement({ ...input, policy: { ...input.policy, merchantBps: 0 } })).toMatchObject({
        commissionMinor: 0, netMinor: 1500,
    });
});

it('rejects unsafe totals and a missing commission policy', () => {
    const lines = input.lines.map(line => ({ ...line, grossMinor: Number.MAX_SAFE_INTEGER }));
    expect(() => calculateSettlement({ ...input, lines })).toThrow('supported monetary range');
    expect(() => calculateSettlement({ ...input, policy: { ...input.policy, marketplaceBps: -1 } })).toThrow();
});
