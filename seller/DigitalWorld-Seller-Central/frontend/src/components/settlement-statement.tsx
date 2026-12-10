'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const entry = z.object({
    _id: z.string(), orderId: z.string(), kind: z.enum(['earning', 'full-refund', 'refund-allocation']), currency: z.string(),
    grossMinor: z.number().int(), commissionMinor: z.number().int(), transactionFeeMinor: z.number().int(),
    shippingDeductionMinor: z.number().int(), netMinor: z.number().int(), policyVersion: z.string(), createdAt: z.string(),
});
const result = z.object({ items: z.array(entry), next: z.string().nullable() });

export default function SettlementStatement({ merchantId }: { merchantId: string }) {
    const [statement, setStatement] = useState<z.infer<typeof result>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const path = '/merchants/' + encodeURIComponent(merchantId) + '/settlements';
        const query = before ? '?' + new URLSearchParams({ before }) : '';
        const data = result.parse(await sellerRequest(path + query, 'GET', undefined, signal));
        if (signal?.aborted) return;
        setStatement(previous => {
            const items = before ? [...(previous?.items ?? []), ...data.items] : data.items;
            return { ...data, items: [...new Map(items.map(item => [item._id, item])).values()] };
        });
        setError('');
    }, [merchantId]);

    useEffect(() => {
        const controller = new AbortController();
        void load(undefined, controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        return () => controller.abort();
    }, [load]);

    async function refresh(before?: string) {
        setBusy(true);
        try { await load(before); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'The settlement statement is unavailable.'); }
        finally { setBusy(false); }
    }

    return <article className="onboarding-panel">
        <h3>Settlement statement</h3>
        <p>Posted earnings and refund adjustments. Payouts require an approved provider.</p>
        {error && <p role="alert">{error}</p>}
        {!statement && !error && <p role="status">Loading settlement entries…</p>}
        {statement?.items.length === 0 && <p>No settlement entries have been posted.</p>}
        {Boolean(statement?.items.length) && <div className="table-wrap"><table>
            <thead><tr>{['Order', 'Entry', 'Gross', 'Commission', 'Fees', 'Shipping', 'Net', 'Policy'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{statement?.items.map(item => <tr key={item._id}>
                <td>{item.orderId}</td><td>{item.kind === 'earning' ? 'Earnings' : item.kind === 'full-refund' ? 'Full refund' : 'Refund allocation'}</td>
                <td>{displayPrice(item.grossMinor, item.currency)}</td><td>{displayPrice(item.commissionMinor, item.currency)}</td>
                <td>{displayPrice(item.transactionFeeMinor, item.currency)}</td><td>{displayPrice(item.shippingDeductionMinor, item.currency)}</td>
                <td>{displayPrice(item.netMinor, item.currency)}</td><td>{item.policyVersion}</td>
            </tr>)}</tbody>
        </table></div>}
        <button className="secondary" disabled={busy} onClick={() => void refresh()}>Refresh statement</button>
        {statement?.next && <button className="secondary" disabled={busy} onClick={() => void refresh(statement.next ?? undefined)}>Load more statements</button>}
    </article>;
}
