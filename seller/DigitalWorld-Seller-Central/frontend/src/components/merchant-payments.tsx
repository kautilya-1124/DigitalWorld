'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { stateLabel } from '../lib/orders';
import { sellerRefresh } from '../lib/realtime';
import { sellerRequest } from '../lib/seller-api';
import SettlementStatement from './settlement-statement';

const page = z.object({
    items: z.array(z.object({
        _id: z.string(), externalOrderId: z.string(), payment: z.string(), totalMinor: z.number(),
        currency: z.string(), reference: z.string().optional(), providerStatus: z.string().optional(), requiresReview: z.boolean(),
    })),
    next: z.string().nullable(), webhookConfigured: z.boolean(),
});

function History({ merchantId }: { merchantId: string }) {
    const [history, setHistory] = useState<z.infer<typeof page>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const path = '/merchants/' + encodeURIComponent(merchantId) + '/payments';
        const data = page.parse(await sellerRequest(path + (before ? '?' + new URLSearchParams({ before }) : ''), 'GET', undefined, signal));
        if (signal?.aborted) return;
        setError('');
        setHistory(previous => ({ ...data, items: before ? [...(previous?.items ?? []), ...data.items] : data.items }));
    }, [merchantId]);

    useEffect(() => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const reload = () => void load(undefined, controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        const refresh = (event: Event) => {
            const detail = (event as CustomEvent<{ merchantId: string; type: string }>).detail;
            if (!detail || (detail.merchantId === merchantId && ['payment.updated', 'order.created'].includes(detail.type))) {
                clearTimeout(timer);
                timer = setTimeout(reload, 450);
            }
        };
        reload();
        window.addEventListener(sellerRefresh, refresh);
        return () => { controller.abort(); clearTimeout(timer); window.removeEventListener(sellerRefresh, refresh); };
    }, [load, merchantId]);

    async function more(before?: string) {
        setBusy(true);
        try { await load(before); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Payment history is unavailable.'); }
        finally { setBusy(false); }
    }

    return <article>
        <h3>Order payment history</h3>
        {history && !history.webhookConfigured && <p>Razorpay verification requires configuration.</p>}
        {error && <p role="alert">{error} <button className="secondary" onClick={() => void more()} disabled={busy}>Retry</button></p>}
        {!history && !error && <p role="status">Loading payment history…</p>}
        {history?.items.length === 0 && <p>No order payment records yet.</p>}
        {Boolean(history?.items.length) && <div className="table-wrap"><table>
            <thead><tr>{['Checkout', 'Seller order total', 'Payment', 'Provider reference', 'Reconciliation'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{history?.items.map(item => <tr key={item._id}>
                <td>{item.externalOrderId}</td><td>{displayPrice(item.totalMinor, item.currency)}</td>
                <td>{stateLabel(item.payment)}{item.providerStatus && ' · ' + item.providerStatus}</td>
                <td>{item.reference ?? '—'}</td><td>{item.requiresReview ? 'Review required' : '—'}</td>
            </tr>)}</tbody>
        </table></div>}
        {history?.next && <button className="secondary" disabled={busy} onClick={() => void more(history.next ?? undefined)}>Load more</button>}
    </article>;
}

export default function MerchantPayments({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const eligible = merchants.filter(merchant => ['owner', 'manager'].includes(merchant.role));
    const [selected, setSelected] = useState(eligible[0]?.id ?? '');
    if (!selected) return <article><p>Payment history requires merchant owner or manager access.</p></article>;
    return <>
        {eligible.length > 1 && <label>Merchant workspace<select value={selected} onChange={event => setSelected(event.target.value)}>
            {eligible.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}
        </select></label>}
        <History merchantId={selected} key={selected} />
        <SettlementStatement merchantId={selected} key={'settlement-' + selected} />
    </>;
}
