'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const method = z.object({ _id: z.string(), code: z.string(), name: z.string(), rateMinor: z.number(), currency: z.string(), active: z.boolean() });
const list = z.object({ items: z.array(method), next: z.string().nullable() });

function Settings({ merchant }: { merchant: { id: string; role: string } }) {
    const path = '/merchants/' + encodeURIComponent(merchant.id) + '/shipping/methods';
    const [data, setData] = useState<z.infer<typeof list>>();
    const [selected, setSelected] = useState<z.infer<typeof method>>();
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();
    const [busy, setBusy] = useState(false);
    const editable = ['owner', 'manager'].includes(merchant.role);
    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const result = list.parse(await sellerRequest(path + (before ? '?' + new URLSearchParams({ before }) : ''), 'GET', undefined, signal));
        if (!signal?.aborted) setData(previous => ({ ...result, items: before ? [...(previous?.items ?? []), ...result.items] : result.items }));
    }, [path]);

    useEffect(() => {
        const controller = new AbortController();
        load(undefined, controller.signal).catch(error => {
            if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
        });
        return () => controller.abort();
    }, [load]);

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setBusy(true);
        setMessage(undefined);
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        try {
            await sellerRequest(path, 'PUT', { ...fields, rateMinor: Number(fields.rateMinor), active: fields.active === 'on' });
            await load();
            setSelected(undefined);
            setMessage({ text: 'Shipping method saved.' });
        } catch (error) {
            setMessage({ error: true, text: error instanceof Error ? error.message : 'Shipping settings are unavailable.' });
        } finally { setBusy(false); }
    }

    return <article>
        <h3>Shipping methods</h3>
        <p>Configure seller rates for storefront integration. Shipments are managed from order details.</p>
        {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
        {!data && !message && <p role="status">Loading shipping methods…</p>}
        {data?.items.length === 0 && <p>No methods configured.</p>}
        {data?.items.map(item => <div className="staff-row" key={item._id}>
            <span>{item.name} · {displayPrice(item.rateMinor, item.currency)} · {item.active ? 'Active' : 'Inactive'}</span>
            {editable && <button className="secondary" onClick={() => setSelected(item)}>Edit method</button>}
        </div>)}
        {data?.next && <button className="secondary" onClick={() => void load(data.next ?? undefined).catch(error => setMessage({ error: true, text: error.message }))}>Load more</button>}
        {editable && <form key={selected?._id ?? 'new'} className="onboarding-fields" onSubmit={save}>
            <label>Method code<input name="code" readOnly={Boolean(selected)} required minLength={2} maxLength={64} defaultValue={selected?.code ?? ''} /></label>
            <label>Method name<input name="name" required minLength={2} maxLength={100} defaultValue={selected?.name ?? ''} /></label>
            <label>Rate in minor units<input name="rateMinor" required type="number" min={0} max={1000000000} defaultValue={selected?.rateMinor ?? ''} /></label>
            <label>Currency<select name="currency" defaultValue={selected?.currency ?? 'INR'}>{['INR', 'USD', 'EUR', 'GBP'].map(value => <option key={value}>{value}</option>)}</select></label>
            <label><input name="active" type="checkbox" defaultChecked={selected?.active ?? true} /> Active</label>
            <button className="secondary" disabled={busy}>{selected ? 'Save method' : 'Add method'}</button>
            {selected && <button type="button" className="secondary" onClick={() => setSelected(undefined)}>Cancel edit</button>}
        </form>}
    </article>;
}

export default function ShippingSettings({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const [id, setId] = useState(merchants[0]?.id);
    const merchant = merchants.find(item => item.id === id);
    if (!merchant) return <article><p>No active merchant workspace is available.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={id} onChange={event => setId(event.target.value)}>
            {merchants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        <Settings key={merchant.id} merchant={merchant} />
    </>;
}
