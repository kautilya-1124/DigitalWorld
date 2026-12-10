import { afterEach, expect, it, vi } from 'vitest';
import { displayExactPrice } from '../src/lib/catalog';
import { sellerRequest } from '../src/lib/seller-api';

afterEach(() => vi.restoreAllMocks());

it('keeps exact money digits for large totals and negative minor units', () => {
    expect(displayExactPrice('900719925474099325', 'USD', 'en-US')).toBe('$9,007,199,254,740,993.25');
    expect(displayExactPrice('-5', 'INR', 'en-IN')).toBe('-₹0.05');
    expect(displayExactPrice('0', 'EUR', 'en-US')).toBe('€0.00');
});

it('uses the same-origin proxy with no-store and forwards cancellation', async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    await expect(sellerRequest('/fixture/actions', 'POST', { quantity: 2 }, controller.signal)).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith('/seller-api/v1/fixture/actions', expect.objectContaining({
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: '{"quantity":2}',
    }));
    const signal = fetch.mock.calls[0][1]?.signal;
    controller.abort();
    expect(signal?.aborted).toBe(true);
});

it('surfaces a JSON service error and safely handles an intermediary response', async () => {
    vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ error: 'Please reload the record.' }, { status: 409 }))
        .mockResolvedValueOnce(new Response('<html>Fixture intermediary</html>', { status: 502 }));
    await expect(sellerRequest('/fixture')).rejects.toThrow('Please reload the record.');
    await expect(sellerRequest('/fixture')).rejects.toThrow('The seller API is unavailable.');
});
