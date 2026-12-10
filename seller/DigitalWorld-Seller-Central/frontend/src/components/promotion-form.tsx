'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { marketplace, type CatalogOptions } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const productList = z.object({ items: z.array(z.object({ _id: z.string(), details: z.object({ name: z.string(), sku: z.string() }) })), total: z.number() });

function ProductPicker({ path }: { path: string }) {
    const [query, setQuery] = useState('');
    const [data, setData] = useState<z.infer<typeof productList>>();
    const [selected, setSelected] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    async function search() {
        setBusy(true);
        setError('');
        setSelected('');
        setData(undefined);
        try { setData(productList.parse(await sellerRequest(path + '&' + new URLSearchParams({ q: query.trim() })))); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Product search failed.'); }
        finally { setBusy(false); }
    }
    return <>
        <label>Product name or SKU<input value={query} maxLength={100} onChange={event => setQuery(event.target.value)} /></label>
        <button className="secondary" disabled={busy} type="button" onClick={() => void search()}>Find published products</button>
        {error && <p role="alert">{error}</p>}
        {data && data.items.length === 0 && <p role="status">No matching published products.</p>}
        {data && data.items.length > 0 && <label>Published product<select name="productId" required value={selected} onChange={event => setSelected(event.target.value)}>
            <option value="">Select a product</option>
            {data.items.map(product => <option key={product._id} value={product._id}>{product.details.name} ({product.details.sku})</option>)}
        </select></label>}
        {data && data.total > data.items.length && <p>Refine your search to find more products.</p>}
    </>;
}

function hundredths(value: string) {
    const [whole, fraction = ''] = value.split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export default function PromotionForm({ options, productPath, onCreate }: { options: CatalogOptions; productPath: string; onCreate: (data: object) => Promise<void> }) {
    const [market, setMarket] = useState<z.infer<typeof marketplace>>('DIGITALWORLD');
    const [kind, setKind] = useState('percentage');
    const [scope, setScope] = useState('all');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const value = (key: string) => String(data.get(key) ?? '').trim();
        setError('');
        if (scope === 'product' && !value('productId')) { setError('Find and select a published product.'); return; }
        if (new Date(value('endsAt')) <= new Date(value('startsAt'))) { setError('End time must be after the start time.'); return; }
        setBusy(true);
        try {
            await onCreate({ name: value('name'), marketplace: market, currency: value('currency'), kind,
                value: hundredths(value('discount')), code: value('code') || undefined,
                redemptionLimit: value('limit') ? Number(value('limit')) : undefined, minimumMinor: hundredths(value('minimum')),
                startsAt: new Date(value('startsAt')).toISOString(), endsAt: new Date(value('endsAt')).toISOString(),
                productId: value('productId') || undefined, category: value('category') || undefined });
            form.reset();
            setMarket('DIGITALWORLD');
            setKind('percentage');
            setScope('all');
        } catch (failure) { setError(failure instanceof Error ? failure.message : 'Campaign creation failed.'); }
        finally { setBusy(false); }
    }

    return <form className="onboarding-fields" onSubmit={submit}>
        <fieldset disabled={busy}>
            <legend>Create a campaign</legend>
            <label>Campaign name<input name="name" minLength={2} maxLength={100} required /></label>
            <label>Marketplace<select value={market} onChange={event => setMarket(marketplace.parse(event.target.value))}>
                {marketplace.options.map(option => <option key={option}>{option}</option>)}
            </select></label>
            <label>Currency<select name="currency">{options.currencies.map(currency => <option key={currency}>{currency}</option>)}</select></label>
            <label>Discount type<select value={kind} onChange={event => setKind(event.target.value)}>
                <option value="percentage">Percentage</option><option value="fixed">Fixed amount</option>
            </select></label>
            <label>{kind === 'percentage' ? 'Discount (%)' : 'Discount amount'}<input key={kind} name="discount" inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" required /></label>
            <label>Coupon code (optional)<input name="code" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,31}" /></label>
            <label>Maximum uses (optional)<input name="limit" type="number" min="1" max="1000000000" step="1" /></label>
            <label>Minimum eligible subtotal<input name="minimum" inputMode="decimal" pattern="[0-9]{1,12}([.][0-9]{1,2})?" /></label>
            <label>Eligible items<select value={scope} onChange={event => setScope(event.target.value)}>
                <option value="all">All products</option><option value="category">Category</option><option value="product">Specific product</option>
            </select></label>
            {scope === 'category' && <label>Category<select key={market} name="category" required>
                <option value="">Select a category</option>{options.categories[market].map(category => <option key={category}>{category}</option>)}
            </select></label>}
            {scope === 'product' && <ProductPicker key={market} path={productPath + '?status=published&marketplace=' + market} />}
            <label>Starts (local time)<input name="startsAt" type="datetime-local" required /></label>
            <label>Ends (local time)<input name="endsAt" type="datetime-local" required /></label>
            <button type="submit">{busy ? 'Creating campaign…' : 'Create campaign'}</button>
        </fieldset>
        {error && <p role="alert">{error}</p>}
    </form>;
}
