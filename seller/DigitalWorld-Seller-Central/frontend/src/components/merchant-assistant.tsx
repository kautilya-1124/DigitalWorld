'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayExactPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const capability = z.object({ listingDrafts: z.boolean(), providerConfigured: z.boolean(),
    imageImprovement: z.literal('provider-required'), reviewSummaries: z.literal('review-source-required') });
const period = { from: z.iso.date(), to: z.iso.date() };
const minor = z.string().regex(/^-?\d+$/);
const money = z.object({ currency: z.enum(['INR', 'USD', 'EUR', 'GBP']), valueMinor: minor });
const answer = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('help'), heading: z.string(), path: z.enum(['/dashboard/products', '/dashboard/orders', '/dashboard/marketing']), steps: z.array(z.string()) }),
    z.object({ kind: z.literal('stock'), more: z.boolean(), rows: z.array(z.object({ sku: z.string(), warehouse: z.string(), available: z.number(), lowThreshold: z.number() })) }),
    z.object({ kind: z.literal('orders'), ...period, rows: z.array(money.extend({ orders: z.number() })) }),
    z.object({ kind: z.literal('payments'), ...period, rows: z.array(money.extend({ captures: z.number() })) }),
    z.object({ kind: z.literal('settlements'), ...period, rows: z.array(money.extend({ grossMinor: minor })) }),
]);
const listing = z.object({ title: z.string(), description: z.string(), seoTitle: z.string(), seoDescription: z.string(), category: z.string() });
const prompts = ['Which items are low on stock?', 'How many orders did I receive in the last 7 days?', 'How much was captured?',
    'What are my posted earnings?', 'How do I publish a product?', 'How do I handle a return?', 'How do I create a coupon?'];

function Response({ data }: { data: z.infer<typeof answer> }) {
    if (data.kind === 'help') return <><h3>{data.heading}</h3><ol>{data.steps.map(step => <li key={step}>{step}</li>)}</ol><Link href={data.path}>Open workspace</Link></>;
    if (data.kind === 'stock') return <>
        <h3>Low-stock positions</h3>
        {data.rows.length === 0 ? <p>No published items are at or below their stock threshold.</p> : <ul>
            {data.rows.map(row => <li key={row.sku + ':' + row.warehouse}>{row.sku} at {row.warehouse} has {row.available} available. Add {row.lowThreshold - row.available + 1} to move above its alert threshold.</li>)}
        </ul>}
        {data.more && <p>Showing the 20 positions with the least stock available.</p>}
        <Link href="/dashboard/inventory">Open Inventory</Link>
    </>;
    const heading = { orders: 'Orders placed', payments: 'Verified captures', settlements: 'Posted settlement activity' }[data.kind];
    return <><h3>{heading}</h3><p>{data.from} to {data.to} (UTC)</p>
        {data.rows.length === 0 ? <p>No activity for this period.</p> : <ul>
            {data.rows.map(row => <li key={row.currency}>{'orders' in row ? `${row.orders} ${row.orders === 1 ? 'order' : 'orders'} totaling `
                : 'captures' in row ? `${row.captures} ${row.captures === 1 ? 'capture' : 'captures'} totaling ` : 'Net ledger activity '}
                {displayExactPrice(row.valueMinor, row.currency)}{'grossMinor' in row && ` · Posted gross ${displayExactPrice(row.grossMinor, row.currency)}`}</li>)}
        </ul>}
        <Link href="/dashboard/analytics">Open Analytics</Link>
    </>;
}

function ListingDrafts({ path }: { path: string }) {
    const [draft, setDraft] = useState<z.infer<typeof listing>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const sku = new FormData(event.currentTarget).get('sku');
        setDraft(undefined);
        setBusy(true);
        setError('');
        try { setDraft(listing.parse(await sellerRequest(path + '/listing-draft', 'POST', { sku }))); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Listing generation is unavailable.'); }
        finally { setBusy(false); }
    }
    return <>
        <form className="onboarding-fields" onSubmit={submit}>
            <label>Product SKU<input name="sku" required maxLength={64} /></label>
            <button disabled={busy}>{busy ? 'Generating…' : 'Generate listing draft'}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {draft && <section aria-label="Listing draft" aria-live="polite"><p>Review the draft against your product details before copying it to Products.</p>
            <dl>{[['Title', draft.title], ['Description', draft.description], ['SEO title', draft.seoTitle], ['SEO description', draft.seoDescription],
                ['Suggested category', draft.category]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>}
    </>;
}

function Assistant({ merchantId }: { merchantId: string }) {
    const path = '/merchants/' + encodeURIComponent(merchantId) + '/assistant';
    const [info, setInfo] = useState<z.infer<typeof capability>>();
    const [infoError, setInfoError] = useState('');
    const [question, setQuestion] = useState('');
    const [result, setResult] = useState<z.infer<typeof answer>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        void sellerRequest(path, 'GET', undefined, controller.signal).then(value => setInfo(capability.parse(value))).catch(failure => {
            if (!controller.signal.aborted) setInfoError(failure.message);
        });
        return () => controller.abort();
    }, [path]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setBusy(true);
        setError('');
        setResult(undefined);
        try { setResult(answer.parse(await sellerRequest(path + '/ask', 'POST', { question }))); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'The assistant is unavailable.'); }
        finally { setBusy(false); }
    }
    return <>
        <article><h2>Ask about your workspace</h2>
            <p>Use a supported question about stock, sales, payments, settlements, or seller workflows. Financial questions default to 30 days.</p>
            <form className="onboarding-fields" onSubmit={submit}>
                <label>Question<input required maxLength={160} value={question} onChange={event => setQuestion(event.target.value)} /></label>
                <button disabled={busy}>{busy ? 'Checking…' : 'Ask assistant'}</button>
            </form>
            <details><summary>Supported questions</summary><ul>{prompts.map(prompt => <li key={prompt}>
                <button className="secondary" type="button" onClick={() => setQuestion(prompt)}>{prompt}</button>
            </li>)}</ul></details>
            {error && <p role="alert">{error}</p>}
            {result && <section aria-live="polite"><Response data={result} /></section>}
        </article>
        <article><h2>AI listing drafts</h2>
            {infoError && <p role="alert">{infoError}</p>}
            {!info && !infoError && <p role="status">Checking provider availability…</p>}
            {info?.listingDrafts ? <ListingDrafts path={path} /> : info && <p>{info.providerConfigured
                ? 'Listing generation is temporarily unavailable while the catalog reconnects.'
                : 'An approved AI provider is required to generate titles, descriptions, SEO suggestions, and categories.'}</p>}
            {info && <p>Image improvement requires an approved image provider. Review summaries require a customer-review data source.</p>}
        </article>
    </>;
}

export default function MerchantAssistant({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const [selected, setSelected] = useState('');
    const eligible = merchants.filter(item => ['owner', 'manager'].includes(item.role));
    const merchant = eligible.find(item => item.id === selected) ?? eligible[0];
    if (!merchant) return <article><p>Merchant owners and managers can use the assistant.</p></article>;
    return <>
        {eligible.length > 1 && <label>Merchant workspace<select value={merchant.id} onChange={event => setSelected(event.target.value)}>
            {eligible.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>}
        <Assistant key={merchant.id} merchantId={merchant.id} />
    </>;
}
