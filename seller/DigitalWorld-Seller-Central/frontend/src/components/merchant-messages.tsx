'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { sellerRefresh } from '../lib/realtime';
import { sellerRequest } from '../lib/seller-api';
import OrderMessages, { messagesPath } from './order-messages';

const thread = z.object({
    orderId: z.string(), externalOrderId: z.string(), marketplace: z.string(), updatedAt: z.iso.datetime(), unread: z.boolean(),
});
const inbox = z.object({ items: z.array(thread), next: z.string().nullable() });

function Inbox({ merchantId }: { merchantId: string }) {
    const [data, setData] = useState<z.infer<typeof inbox>>();
    const [selected, setSelected] = useState<string>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const query = before ? '?' + new URLSearchParams({ before }) : '';
        const result = inbox.parse(await sellerRequest(messagesPath(merchantId) + query, 'GET', undefined, signal));
        if (signal?.aborted) return;
        setData(previous => before && previous?.next !== before ? previous : ({
            ...result, items: [...new Map([...(before ? previous?.items ?? [] : []), ...result.items].map(item => [item.orderId, item])).values()],
        }));
        setError('');
    }, [merchantId]);

    useEffect(() => {
        const controller = new AbortController();
        const refresh = () => void load(undefined, controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        const live = (event: Event) => {
            const detail = (event as CustomEvent<{ merchantId?: string; type?: string }>).detail;
            if (!detail || (detail.merchantId === merchantId && detail.type === 'message.received')) refresh();
        };
        refresh();
        window.addEventListener(sellerRefresh, live);
        return () => { controller.abort(); window.removeEventListener(sellerRefresh, live); };
    }, [load, merchantId]);

    async function refresh(before?: string) {
        setBusy(true);
        try { await load(before); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Messages are unavailable.'); }
        finally { setBusy(false); }
    }
    return <article>
        <h2>Order messages</h2>
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Loading conversations…</p>}
        {data?.items.length === 0 && <p>No conversations yet. Open an order to start one.</p>}
        {data?.items.map(item => <div className="staff-row" key={item.orderId}>
            <button className="secondary" aria-pressed={selected === item.orderId} onClick={() => setSelected(item.orderId)}>{item.externalOrderId}</button>
            <span>{item.marketplace}</span>
            <small><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString()}</time>{item.unread && ' · Unread'}</small>
        </div>)}
        <button className="secondary" disabled={busy} onClick={() => void refresh()}>Refresh inbox</button>
        {data?.next && <button className="secondary" disabled={busy} onClick={() => void refresh(data.next ?? undefined)}>Load more conversations</button>}
        {selected && <OrderMessages key={selected} merchantId={merchantId} orderId={selected} onChange={() => void refresh()} />}
    </article>;
}

export default function MerchantMessages({ merchants }: { merchants: { id: string; name: string }[] }) {
    const [selected, setSelected] = useState(merchants[0]?.id ?? '');
    if (!selected) return <article><p>Order messages require a merchant workspace.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={selected} onChange={event => setSelected(event.target.value)}>
            {merchants.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}
        </select></label>}
        <Inbox key={selected} merchantId={selected} />
    </>;
}
