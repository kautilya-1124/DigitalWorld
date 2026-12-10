'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const snapshot = z.object({
    amountMinor: z.number(), currency: z.string(), status: z.enum(['allocated', 'checkout-refunded', 'unallocated']),
    eligible: z.array(z.object({ orderId: z.string(), remainingMinor: z.number() })),
    allocations: z.array(z.object({ orderId: z.string(), amountMinor: z.number() })),
});
const endpoint = (reference: string) => '/admin/refunds/' + encodeURIComponent(reference) + '/allocate';

export default function RefundAllocation() {
    const [record, setRecord] = useState<{ reference: string; data: z.infer<typeof snapshot> }>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError('');
        try { await action(); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Refund allocation is unavailable.'); }
        finally { setBusy(false); }
    }
    async function load(reference: string) {
        setRecord({ reference, data: snapshot.parse(await sellerRequest(endpoint(reference))) });
    }
    function lookup(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const reference = String(new FormData(event.currentTarget).get('reference')).trim();
        setRecord(undefined);
        void run(() => load(reference));
    }
    function allocate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!record) return;
        const form = new FormData(event.currentTarget);
        const orders = record.data.eligible.map(item => ({ orderId: item.orderId, amountMinor: Number(form.get(item.orderId)) }))
            .filter(item => item.amountMinor > 0);
        void run(async () => {
            await sellerRequest(endpoint(record.reference), 'POST', { orders });
            await load(record.reference);
        });
    }
    return <article className="onboarding-panel">
        <h3>Allocate a verified refund</h3>
        <form className="onboarding-fields" onSubmit={lookup}>
            <label>Provider refund ID<input required name="reference" minLength={4} maxLength={128} /></label>
            <button className="secondary" disabled={busy}>Find refund</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {record && <div>
            <p>{displayPrice(record.data.amountMinor, record.data.currency)} verified by the payment provider.</p>
            {record.data.status === 'allocated' && <ul>{record.data.allocations.map(row => <li key={row.orderId}>
                {row.orderId} · {displayPrice(row.amountMinor, record.data.currency)}
            </li>)}</ul>}
            {record.data.status === 'checkout-refunded' && <p>The provider refunded this entire checkout.</p>}
            {record.data.status === 'unallocated' && (record.data.eligible.length > 0
                ? <form className="onboarding-fields" onSubmit={allocate}>
                    {record.data.eligible.map(row => <label key={row.orderId}>Order {row.orderId} ({record.data.currency} minor units)
                        <input name={row.orderId} type="number" min={0} max={row.remainingMinor} step={1} defaultValue={0} />
                    </label>)}
                    <button className="secondary" disabled={busy}>Post refund allocation</button>
                </form> : <p>No linked returns have been marked received.</p>)}
        </div>}
    </article>;
}
