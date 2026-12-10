'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { displayPrice, listing } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const queue = z.object({ items: z.array(listing), next: z.string().nullable() });

export default function CatalogReview() {
    const [results, setResults] = useState<z.infer<typeof queue>>();
    const [reasons, setReasons] = useState<Record<string, string>>({});
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function load(before?: string, signal?: AbortSignal) {
        const query = before ? '?' + new URLSearchParams({ before }) : '';
        const value = queue.parse(await sellerRequest('/admin/products' + query, 'GET', undefined, signal));
        setResults(previous => ({ ...value, items: before ? [...(previous?.items ?? []), ...value.items] : value.items }));
    }

    useEffect(() => {
        const controller = new AbortController();
        load(undefined, controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        return () => controller.abort();
    }, []);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError('');
        try { await action(); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'The review could not be saved.'); }
        finally { setBusy(false); }
    }

    async function decide(id: string, revision: number, decision: 'approve' | 'reject') {
        await run(async () => {
            await sellerRequest('/admin/products/' + id + '/decision', 'POST', {
                revision, decision, ...(decision === 'reject' && { reason: reasons[id] }),
            });
            await load();
        });
    }

    return <article>
        <h3>Pending product listings</h3>
        {error && <p role="alert">{error} <button className="secondary" disabled={busy} onClick={() => void run(() => load())}>Reload</button></p>}
        {!results && !error && <p role="status">Loading product reviews…</p>}
        {results?.items.length === 0 && <p>No listings are awaiting review.</p>}
        {results?.items.map(item => <section className="onboarding-fields" key={item._id}>
            <h4>{item.details.name}</h4>
            <p>{item.details.marketplace} · {item.details.category} · {item.details.sku} · {displayPrice(item.details.priceMinor, item.details.currency)}</p>
            <p className="store-copy">{item.details.description}</p>
            <div className="product-images">{item.images.map((id, index) => <Image unoptimized key={id} width={128} height={128}
                src={'/seller-api/v1/admin/products/' + item._id + '/images/' + id} alt={'Listing image ' + (index + 1)} />)}</div>
            <label>Rejection reason<textarea maxLength={500} value={reasons[item._id] ?? ''} onChange={event => {
                const value = event.target.value;
                setReasons(previous => ({ ...previous, [item._id]: value }));
            }} /></label>
            <div className="theme-options">
                <button className="secondary" disabled={busy} onClick={() => void decide(item._id, item.revision, 'approve')}>Approve listing</button>
                <button className="secondary" disabled={busy || (reasons[item._id] ?? '').trim().length < 5}
                    onClick={() => void decide(item._id, item.revision, 'reject')}>Reject listing</button>
            </div>
        </section>)}
        {results?.next && <button className="secondary" disabled={busy} onClick={() => void run(() => load(results.next ?? undefined))}>Load more</button>}
    </article>;
}
