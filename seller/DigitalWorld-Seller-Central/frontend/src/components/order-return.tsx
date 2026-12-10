'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const record = z.object({
    eligible: z.boolean(),
    item: z.object({ currency: z.string(), requestedMinor: z.number(), allocatedMinor: z.number(), reason: z.string(), state: z.string(), note: z.string().optional() }).nullable(),
});

export default function OrderReturn({ path, canManage, orderTotal, currency }: {
    path: string; canManage: boolean; orderTotal: number; currency: string;
}) {
    const [data, setData] = useState<z.infer<typeof record>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async (signal?: AbortSignal) => {
        const next = record.parse(await sellerRequest(path, 'GET', undefined, signal));
        if (!signal?.aborted) setData(next);
    }, [path]);
    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        return () => controller.abort();
    }, [load]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const review = Boolean(data?.item);
        setBusy(true);
        setError('');
        try {
            await sellerRequest(path + (review ? '/review' : ''), 'POST', review
                ? { decision: form.get('decision'), note: form.get('note') }
                : { amountMinor: Number(form.get('amount')), reason: form.get('reason') });
            await load();
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'The return could not be updated.');
        } finally {
            setBusy(false);
        }
    }

    const item = data?.item;
    return <section className="onboarding-panel">
        <h4>Order return</h4>
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Loading return details…</p>}
        {item && <>
            <p>Status <strong>{item.state}</strong></p>
            <p>{displayPrice(item.requestedMinor, item.currency)} requested. {displayPrice(item.allocatedMinor, item.currency)} explicitly allocated.</p>
            <p>{item.reason}</p>
            {item.note && <p>{item.note}</p>}
            {canManage && ['requested', 'approved'].includes(item.state) && <form className="onboarding-fields" onSubmit={submit}>
                <label>Decision<select name="decision">{item.state === 'requested'
                    ? <><option value="approve">Approve request</option><option value="reject">Reject request</option></>
                    : <option value="receive">Record return received</option>}</select></label>
                <label>Review note<input name="note" required minLength={3} maxLength={400} /></label>
                <button className="secondary" disabled={busy}>Save decision</button>
            </form>}
        </>}
        {canManage && data?.eligible && <form className="onboarding-fields" onSubmit={submit}>
            <label>Requested refund in {currency} minor units<input name="amount" type="number" min={1} max={orderTotal} step={1} required /></label>
            <label>Return reason<textarea name="reason" required minLength={5} maxLength={400} /></label>
            <button className="secondary" disabled={busy}>Request return</button>
        </form>}
        {data && !item && !data.eligible && <p>Return requests require a paid delivered or returned-to-origin order.</p>}
    </section>;
}
