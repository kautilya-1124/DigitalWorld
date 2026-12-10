'use client';

import { useEffect, useState } from 'react';
import { z } from 'zod';
import { applicationSchema, type Application } from '../lib/onboarding-api';
import { sellerRequest as onboardingRequest } from '../lib/seller-api';

const path = '/admin/onboarding';
const queue = z.object({
    items: z.array(z.object({ merchantId: z.string(), updatedAt: z.string() })),
    next: z.string().nullable(),
});
const labels: Record<string, string> = {
    merchantType: 'Merchant type', contactName: 'Contact name', contactPhone: 'Phone', legalName: 'Legal name',
    pan: 'PAN', gstin: 'GSTIN', gstApplies: 'GST registration applies', businessAddress: 'Business address',
    pickupAddress: 'Pickup address', warehouseAddress: 'Warehouse address', bankAccount: 'Bank account',
    ifsc: 'IFSC', storeName: 'Proposed store name',
};

function summary(value: unknown) {
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'string') return value;
    const address = z.object({ line: z.string(), city: z.string(), state: z.string(), postalCode: z.string() }).safeParse(value);
    return address.success ? [address.data.line, address.data.city, address.data.state, address.data.postalCode].join(', ') : '—';
}

export default function OnboardingReview() {
    const [results, setResults] = useState<z.infer<typeof queue>>();
    const [selected, setSelected] = useState<{ merchantId: string; application: Application }>();
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    async function load(before?: string, signal?: AbortSignal) {
        const query = before ? '?' + new URLSearchParams({ before }) : '';
        const data = queue.parse(await onboardingRequest(path + query, 'GET', undefined, signal));
        setResults(current => ({ ...data, items: before ? [...(current?.items ?? []), ...data.items] : data.items }));
    }

    useEffect(() => {
        const controller = new AbortController();
        load(undefined, controller.signal).catch(error => {
            if (!controller.signal.aborted) setError(error.message);
        });
        return () => controller.abort();
    }, []);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError('');
        try { await action(); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'The review could not be updated.'); }
        finally { setBusy(false); }
    }

    async function decide(status: 'approved' | 'rejected') {
        if (!selected) return;
        await run(async () => {
            await onboardingRequest(path + '/' + encodeURIComponent(selected.merchantId) + '/decision', 'POST', {
                status, revision: selected.application.revision, ...(status === 'rejected' && { reason }),
            });
            setSelected(undefined);
            setReason('');
            setNotice(status === 'approved' ? 'Application approved.' : 'Application returned to the merchant.');
            await load();
        });
    }

    return <article className="onboarding-panel">
        <h3>Submitted applications</h3>
        {error && <p role="alert">{error} <button className="secondary" disabled={busy} onClick={() => void run(() => load())}>Reload</button></p>}
        {notice && <p role="status">{notice}</p>}
        {!results && !error && <p role="status">Loading the review queue…</p>}
        {results?.items.length === 0 && <p>No applications are awaiting review.</p>}
        {results?.items.map(item => <p key={item.merchantId}>
            <button className="secondary" disabled={busy} onClick={() => void run(async () => {
                setSelected(undefined);
                setReason('');
                const application = applicationSchema.parse(await onboardingRequest(path + '/' + encodeURIComponent(item.merchantId)));
                setSelected({ merchantId: item.merchantId, application });
            })}>Review {item.merchantId}</button> <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleDateString()}</time>
        </p>)}
        {results?.next && <button className="secondary" disabled={busy} onClick={() => void run(() => load(results.next ?? undefined))}>Load more</button>}
        {selected && <section className="onboarding-fields" aria-label="Selected merchant application">
            <h3>Application details</h3>
            <dl>{Object.entries(selected.application.draft).map(([key, value]) => <div key={key}><dt>{labels[key] ?? key}</dt><dd>{summary(value)}</dd></div>)}</dl>
            <ul>{selected.application.documentKinds.map(kind => <li key={kind}><a
                href={'/seller-api/v1' + path + '/' + encodeURIComponent(selected.merchantId) + '/documents/' + encodeURIComponent(kind)}>Download {kind} document</a></li>)}</ul>
            <label>Reason for rejection<textarea maxLength={500} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} /></label>
            <div className="theme-options">
                <button className="secondary" disabled={busy || selected.application.status !== 'submitted'} onClick={() => void decide('approved')}>Approve application</button>
                <button className="secondary" disabled={busy || selected.application.status !== 'submitted' || reason.trim().length < 5} onClick={() => void decide('rejected')}>Reject application</button>
            </div>
        </section>}
    </article>;
}
