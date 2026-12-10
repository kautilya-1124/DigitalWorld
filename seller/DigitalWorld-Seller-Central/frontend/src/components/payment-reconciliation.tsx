'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { sellerRequest } from '../lib/seller-api';
import RefundAllocation from './refund-allocation';

const result = z.object({
    items: z.array(z.object({
        _id: z.string(), providerEventId: z.string(), providerOrderId: z.string().optional(),
        type: z.string(), state: z.string(), issue: z.string().optional(),
    })),
    next: z.string().nullable(),
});

export default function PaymentReconciliation() {
    const [page, setPage] = useState<z.infer<typeof result>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const query = before ? '?' + new URLSearchParams({ before }) : '';
        const data = result.parse(await sellerRequest('/admin/payments/reconciliation' + query, 'GET', undefined, signal));
        if (!signal?.aborted) setPage(previous => ({ ...data, items: before ? [...(previous?.items ?? []), ...data.items] : data.items }));
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        void load(undefined, controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        return () => controller.abort();
    }, [load]);

    async function reload(before?: string) {
        setBusy(true);
        setError('');
        try { await load(before); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Payment exceptions are unavailable.'); }
        finally { setBusy(false); }
    }
    return <><article>
        <h3>Payment exceptions</h3>
        {error && <p role="alert">{error}</p>}
        {!page && !error && <p role="status">Loading payment exceptions…</p>}
        {page?.items.length === 0 && <p>No unmatched or conflicting webhook events.</p>}
        {page?.items.map(item => <div className="staff-row" key={item._id}>
            <strong>{item.type}</strong><span>{item.providerOrderId ?? item.providerEventId}</span>
            <span>{item.state}</span>{item.issue && <span>{item.issue}</span>}
        </div>)}
        <button className="secondary" disabled={busy} onClick={() => void reload()}>Refresh exceptions</button>
        {page?.next && <button className="secondary" disabled={busy} onClick={() => void reload(page.next ?? undefined)}>Load more</button>}
    </article><RefundAllocation /></>;
}
