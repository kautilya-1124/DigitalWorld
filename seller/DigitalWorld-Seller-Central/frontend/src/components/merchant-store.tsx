'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { fileBase64, sellerRequest } from '../lib/seller-api';
import { storeSchema, type Store } from '../lib/store';
import Storefront from './storefront';
import StoreStaff from './store-staff';

type Merchant = { id: string; name: string };
const responseSchema = z.object({ store: storeSchema.nullable(), merchantStatus: z.string(), role: z.string() });
const savedSchema = z.object({ store: storeSchema });
const defaults: Store = {
    name: '', slug: '', description: '', publicEmail: '', shippingPolicy: '', returnPolicy: '',
    accent: '#6840c7', assets: [], revision: 0, status: 'draft',
};

function StoreEditor({ merchant }: { merchant: Merchant }) {
    const merchantPath = '/merchants/' + encodeURIComponent(merchant.id);
    const path = merchantPath + '/store';
    const [access, setAccess] = useState<z.infer<typeof responseSchema>>();
    const [current, setCurrent] = useState<Store>();
    const [preview, setPreview] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();

    useEffect(() => {
        const controller = new AbortController();
        sellerRequest(path, 'GET', undefined, controller.signal).then(value => {
            const data = responseSchema.parse(value);
            setAccess(data);
            setCurrent(data.store ?? { ...defaults, name: merchant.name });
        }).catch(error => {
            if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
        });
        return () => controller.abort();
    }, [path, merchant.name]);

    async function run(task: () => Promise<unknown>, success: string) {
        setBusy(true);
        setMessage(undefined);
        try {
            const data = savedSchema.parse(await task());
            setCurrent(data.store);
            setAccess(previous => previous && { ...previous, store: data.store });
            setMessage({ text: success });
        } catch (error) {
            setMessage({ error: true, text: error instanceof Error ? error.message : 'Unable to save changes.' });
        } finally {
            setBusy(false);
        }
    }

    if (!access || !current) return <article>{message ? <p role="alert">{message.text}</p> : <p role="status">Loading store…</p>}</article>;
    if (access.merchantStatus !== 'approved') return <article>
        <p>Merchant approval is required before creating a store.</p>
        {access.role === 'owner' && <Link href="/dashboard/onboarding">Open merchant onboarding</Link>}
    </article>;

    const editable = access.role === 'owner' || access.role === 'manager';
    const hasStore = current.revision > 0;
    const update = (key: keyof Store, value: string) => setCurrent({ ...current, [key]: value });

    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!current) return;
        const { assets, ...fields } = current;
        void run(() => sellerRequest(path, 'PUT', fields), assets.length ? 'Store and media settings saved.' : 'Store saved.');
    }

    async function upload(kind: string, file?: File) {
        if (!file || !current || busy) return;
        if (file.size > 512 * 1024) {
            setMessage({ error: true, text: 'Choose a PNG or JPEG up to 512 KiB.' });
            return;
        }
        await run(async () => sellerRequest(path + '/assets/' + kind, 'PUT', {
            revision: current.revision, mime: file.type, contents: await fileBase64(file),
        }), 'Store image saved.');
    }

    return <>
        <article>
            {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
            {editable ? <form className="onboarding-fields" onSubmit={save}>
                <label>Store name<input maxLength={100} required value={current.name} onChange={event => update('name', event.target.value)} /></label>
                <label>Store address<input maxLength={60} minLength={3} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={access.role !== 'owner' && current.status === 'published'}
                    required value={current.slug} onChange={event => update('slug', event.target.value)} /></label>
                <label>Description<textarea maxLength={2000} value={current.description} onChange={event => update('description', event.target.value)} /></label>
                <label>Public business email<input maxLength={254} type="email" value={current.publicEmail} onChange={event => update('publicEmail', event.target.value)} /></label>
                <label>Shipping policy<textarea maxLength={5000} value={current.shippingPolicy} onChange={event => update('shippingPolicy', event.target.value)} /></label>
                <label>Return policy<textarea maxLength={5000} value={current.returnPolicy} onChange={event => update('returnPolicy', event.target.value)} /></label>
                <label>Store accent<input type="color" value={current.accent} onChange={event => update('accent', event.target.value)} /></label>
                {access.role === 'owner' && <label>Visibility<select value={current.status} onChange={event => update('status', event.target.value)}>
                    <option value="draft">Draft</option><option value="published">Published</option>
                </select></label>}
                <button className="secondary" disabled={busy}>{hasStore ? 'Save changes' : 'Create store'}</button>
            </form> : !hasStore && <p>The store owner has yet to create a store.</p>}
            {hasStore && editable && <div className="onboarding-fields">
                {['logo', 'banner'].map(kind => <label key={kind}>Store {kind}
                    <input type="file" accept=".png,.jpg,.jpeg" disabled={busy} onChange={event => void upload(kind, event.target.files?.[0])} />
                </label>)}
            </div>}
            {hasStore && <div className="theme-options">
                <button className="secondary" onClick={() => setPreview(value => !value)} aria-expanded={preview}>{preview ? 'Hide preview' : 'Preview store'}</button>
                {access.store?.status === 'published' && <Link href={'/stores/' + encodeURIComponent(access.store.slug)}>View published store</Link>}
            </div>}
            {preview && <Storefront store={current} assetPath={'/seller-api/v1' + path + '/assets'} revision={current.revision} />}
        </article>
        {access.role === 'owner' && <StoreStaff merchantPath={merchantPath} />}
    </>;
}

export default function MerchantStore({ merchants }: { merchants: Merchant[] }) {
    const [active, setActive] = useState(merchants[0]?.id ?? '');
    const merchant = merchants.find(item => item.id === active);
    if (!merchant) return <article><p>No merchant workspace is available for this account.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={active} onChange={event => setActive(event.target.value)}>
            {merchants.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>}
        <StoreEditor merchant={merchant} key={active} />
    </>;
}
