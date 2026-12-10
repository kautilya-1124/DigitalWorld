'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const condition = z.enum(['new', 'refurbished']);
const capability = z.object({
    status: z.enum(['ready', 'configuration-required', 'storage-unavailable']), source: z.string().nullable(),
});
const resultSchema = capability.extend({
    sku: z.string(), currency: z.enum(['INR', 'USD', 'EUR', 'GBP']), merchantPriceMinor: z.number().int(),
    merchantCondition: condition.nullable(), identityReady: z.boolean(), condition,
    comparison: z.object({ observedAt: z.iso.datetime().nullable(), cacheUntil: z.iso.datetime().nullable(),
        offers: z.array(z.object({ retailer: z.string(), url: z.url({ protocol: /^https$/ }), priceMinor: z.number().int() })),
        history: z.array(z.object({ observedAt: z.iso.datetime(), lowestMinor: z.number().int() })),
    }).nullable(),
    priceReference: z.object({ lowestMinor: z.number().int(), differenceMinor: z.number().int() }).nullable(),
});
type Result = z.infer<typeof resultSchema>;

function ComparisonResult({ data }: { data: Result }) {
    const { comparison, priceReference, currency } = data;
    const money = (amount: number) => displayPrice(amount, currency);
    const timestamp = (value: string) => <time dateTime={value}>{new Date(value).toLocaleString()}</time>;
    const difference = priceReference?.differenceMinor;
    const expired = comparison?.cacheUntil && Date.parse(comparison.cacheUntil) <= Date.now();
    return <section aria-label="Price comparison result">
        <h3>{data.sku}</h3>
        <p>Your listing price is {money(data.merchantPriceMinor)}. Comparing {data.condition} offers in {currency}.</p>
        {!data.identityReady && <p>Save a valid GTIN on this variant and add a brand and a Model specification to its product.</p>}
        {comparison && <>
            {comparison.observedAt && <p>{data.source} observed prices on {timestamp(comparison.observedAt)}.</p>}
            {!comparison.observedAt && <p>Search for offers to start the price history.</p>}
            {expired && <p>The recorded offers have expired. Search again for a fresh comparison.</p>}
            {!expired && comparison.observedAt && comparison.offers.length === 0 && <p>The search returned no offers with matching identity, currency, and condition.</p>}
            {!expired && comparison.offers.length > 0 && <>
                <ul>{comparison.offers.map(offer => <li key={offer.url}>
                    <a href={offer.url} target="_blank" rel="noopener noreferrer">{offer.retailer}</a> · {money(offer.priceMinor)}
                </li>)}</ul>
                {difference === undefined ? <p>Save a matching Condition specification to compare your price with these offers.</p>
                    : <p>{difference === 0 ? 'Your price matches the lowest comparable offer.'
                        : difference > 0 ? `Your price is ${money(difference)} above the lowest comparable offer. Review your costs before changing it.`
                            : `Your price is ${money(-difference)} below the lowest comparable offer. Review your margin before changing it.`}</p>}
            </>}
            {comparison.history.length > 0 && <><h4>Lowest observed price</h4><ul>
                {comparison.history.map(point => <li key={point.observedAt}>{timestamp(point.observedAt)} · {money(point.lowestMinor)}</li>)}
            </ul></>}
        </>}
    </section>;
}

function Workspace({ merchantId }: { merchantId: string }) {
    const path = '/merchants/' + encodeURIComponent(merchantId) + '/price-comparison';
    const [state, setState] = useState<z.infer<typeof capability>>();
    const [data, setData] = useState<Result>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        void sellerRequest(path, 'GET', undefined, controller.signal).then(value => setState(capability.parse(value))).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        return () => controller.abort();
    }, [path]);

    useEffect(() => {
        if (!data?.comparison?.cacheUntil || !data.comparison.offers.length) return;
        const expiresIn = Date.parse(data.comparison.cacheUntil) - Date.now();
        const timer = setTimeout(() => setData(previous => previous === data && previous.comparison
            ? { ...previous, comparison: { ...previous.comparison, offers: [] }, priceReference: null } : previous), Math.max(0, expiresIn));
        return () => clearTimeout(timer);
    }, [data]);

    async function load(query: { sku: string; condition: string }, refresh: boolean) {
        setBusy(true);
        setError('');
        if (!refresh) setData(undefined);
        try {
            const value = refresh ? await sellerRequest(path + '/search', 'POST', query)
                : await sellerRequest(path + '/variant?' + new URLSearchParams(query));
            const result = resultSchema.parse(value);
            setState(result);
            setData(result);
        } catch (failure) { setError(failure instanceof Error ? failure.message : 'Price comparison is unavailable.'); }
        finally { setBusy(false); }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void load({ sku: String(form.get('sku') ?? ''), condition: String(form.get('condition')) }, false);
    }
    return <article className="price-comparison">
        <h2>Competitor offers</h2>
        {state?.status === 'configuration-required' && <p role="status">An approved offer provider is required for live price searches.</p>}
        {state?.status === 'storage-unavailable' && <p role="status">Price comparison storage is temporarily unavailable.</p>}
        {state?.status === 'ready' && <p>Offer source {state.source}</p>}
        <form className="onboarding-fields" onSubmit={submit}>
            <label>Variant SKU<input name="sku" required maxLength={129} aria-describedby="variant-sku-help" /></label>
            <small id="variant-sku-help">Find the full variant SKU in <Link href="/dashboard/inventory">Inventory</Link>.</small>
            <label>Offer condition<select name="condition"><option value="new">New</option><option value="refurbished">Refurbished</option></select></label>
            <button disabled={busy}>Check variant</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Checking prices…</p>}
        {data && <>
            {data.status === 'ready' && data.identityReady && <button className="secondary" disabled={busy}
                onClick={() => void load({ sku: data.sku, condition: data.condition }, true)}>Search offers for {data.sku}</button>}
            <ComparisonResult data={data} />
        </>}
    </article>;
}

export default function MerchantPriceComparison({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const [selected, setSelected] = useState('');
    const eligible = merchants.filter(item => ['owner', 'manager'].includes(item.role));
    const merchant = eligible.find(item => item.id === selected) ?? eligible[0];
    if (!merchant) return <article><p>Merchant owners and managers can check competitor prices.</p></article>;
    return <>
        {eligible.length > 1 && <label>Merchant workspace<select value={merchant.id} onChange={event => setSelected(event.target.value)}>
            {eligible.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>}
        <Workspace key={merchant.id} merchantId={merchant.id} />
    </>;
}
