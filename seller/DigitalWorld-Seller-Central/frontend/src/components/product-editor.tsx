'use client';

import Image from 'next/image';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { marketplace, newProduct, type CatalogOptions, type Listing, type ProductData } from '../lib/catalog';
import { fileBase64, sellerRequest } from '../lib/seller-api';

const tryOnCategories = ['tops', 'bottoms', 'dresses', 'outerwear'] as const;

export default function ProductEditor({ item, options, path, editable, owner, onChange }: {
    item: Listing | null; options: CatalogOptions; path: string; editable: boolean; owner: boolean; onChange: (id?: string) => void;
}) {
    const [product, setProduct] = useState<ProductData>(item?.details ?? newProduct);
    const [tags, setTags] = useState(item?.details.tags.join(', ') ?? '');
    const [specs, setSpecs] = useState(item?.details.specs.map(row => row.name + ': ' + row.value).join('\n') ?? '');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [mediaFile, setMediaFile] = useState<File>();
    const [copySku, setCopySku] = useState('');
    const draft = !item || item.status === 'draft';
    const update = <Key extends keyof ProductData>(key: Key, value: ProductData[Key]) => setProduct(previous => ({ ...previous, [key]: value }));

    async function run(action: () => Promise<string | undefined>) {
        setBusy(true);
        setMessage('');
        try {
            const target = await action();
            onChange(target);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'The listing update failed.');
        } finally {
            setBusy(false);
        }
    }

    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        void run(async () => {
            const specifications = specs.split('\n').map(value => value.trim()).filter(Boolean).map(value => {
                const delimiter = value.indexOf(':');
                if (delimiter < 1 || !value.slice(delimiter + 1).trim()) throw new Error('Enter each specification as a name and value separated by a colon.');
                return { name: value.slice(0, delimiter).trim(), value: value.slice(delimiter + 1).trim() };
            });
            const details = { ...product, specs: specifications, tags: tags.split(',').map(tag => tag.trim()).filter(Boolean) };
            if (!item) {
                return z.object({ id: z.string() }).parse(await sellerRequest(path, 'POST', details)).id;
            }
            await sellerRequest(path + '/' + item._id, 'PUT', { details, revision: item.revision });
            return item._id;
        });
    }

    function transition(action: string) {
        if (!item) return;
        if (['archive', 'unpublish'].includes(action) && !window.confirm('Update visibility for this listing?')) return;
        void run(async () => {
            await sellerRequest(path + '/' + item._id + '/transition', 'POST', { revision: item.revision, action });
            return item._id;
        });
    }

    const text = (key: 'name' | 'sku' | 'brand' | 'taxCode' | 'seoTitle', label: string, maxLength: number, required = false) =>
        <label>{label}<input required={required} maxLength={maxLength} value={product[key]} onChange={event => update(key, event.target.value)} /></label>;

    const number = (value: number | null, label: string, onChange: (next: number | null) => void, min = 1) =>
        <label key={label}>{label}<input type="number" min={min} step={1} value={value ?? ''} onChange={event =>
            onChange(event.target.value ? Number(event.target.value) : null)} /></label>;

    return <article className="onboarding-panel">
        <h3>{item ? item.details.name : 'New product draft'}</h3>
        {item && <p>Listing status <strong>{item.status}</strong></p>}
        {item?.rejection && <p role="status">Review feedback · {item.rejection}</p>}
        {message && <p role="alert">{message}</p>}
        {editable && draft ? <form className="onboarding-fields" onSubmit={save}>
            {text('name', 'Product name', 200, true)}{text('sku', 'SKU', 64, true)}{text('brand', 'Brand', 100)}
            <label>Marketplace<select value={product.marketplace} onChange={event => {
                setProduct(previous => ({ ...previous, marketplace: marketplace.parse(event.target.value), category: '', tryOn: null }));
            }}>
                {marketplace.options.map(option => <option key={option}>{option}</option>)}
            </select></label>
            <label>Category<select required value={product.category} onChange={event => {
                setProduct(previous => ({ ...previous, category: event.target.value, tryOn: null }));
            }}>
                <option value="">Select category</option>
                {options.categories[product.marketplace].map(category => <option key={category}>{category}</option>)}
            </select></label>
            {number(product.priceMinor, 'Price in minor units', value => update('priceMinor', value ?? 0), 0)}
            <label>Currency<select value={product.currency} onChange={event => update('currency', event.target.value)}>
                {options.currencies.map(value => <option key={value}>{value}</option>)}
            </select></label>
            <label>Description<textarea maxLength={20000} value={product.description} onChange={event => update('description', event.target.value)} /></label>
            <label>Tags, separated by commas<input value={tags} onChange={event => setTags(event.target.value)} /></label>
            <label>Specifications, one per line as Name: Value<textarea value={specs} onChange={event => setSpecs(event.target.value)} /></label>
            <label>Warranty<textarea maxLength={500} value={product.warranty} onChange={event => update('warranty', event.target.value)} /></label>
            {text('taxCode', 'Tax classification code', 32)}
            {number(product.weightGrams, 'Weight in grams', value => update('weightGrams', value))}
            <fieldset><legend>Shipping dimensions in millimetres</legend>
                {(['length', 'width', 'height'] as const).map(dimension => number(product.dimensionsMm?.[dimension] ?? null, dimension, value =>
                    update('dimensionsMm', value === null ? null : { length: 0, width: 0, height: 0, ...product.dimensionsMm, [dimension]: value })))}
            </fieldset>
            {text('seoTitle', 'SEO title', 70)}
            <label>SEO description<textarea maxLength={160} value={product.seoDescription} onChange={event => update('seoDescription', event.target.value)} /></label>
            {product.marketplace === 'FASHIONWORLD' && !['footwear', 'fashion-accessories'].includes(product.category) && item && item.images.length > 0 && <fieldset>
                <legend>OpenWear garment metadata</legend>
                <label>Garment category<select value={product.tryOn?.garmentCategory ?? ''} onChange={event => {
                    const choice = tryOnCategories.find(value => value === event.target.value);
                    update('tryOn', choice ? { channel: 'OPENWEAR', garmentCategory: choice, imageId: product.tryOn?.imageId ?? item.images[0] } : null);
                }}>
                    <option value="">No compatible garment configured</option>
                    {tryOnCategories.map(value => <option key={value}>{value}</option>)}
                </select></label>
                {product.tryOn && <label>Garment image<select value={product.tryOn.imageId} onChange={event =>
                    product.tryOn && update('tryOn', { ...product.tryOn, imageId: event.target.value })}>
                    {item.images.map((id, index) => <option value={id} key={id}>Image {index + 1}</option>)}
                </select></label>}
            </fieldset>}
            <button className="secondary" disabled={busy}>{item ? 'Save draft' : 'Create draft'}</button>
        </form> : item && <div>
            <p>{item.details.brand} · {item.details.sku} · {item.details.marketplace} · {item.details.category}</p>
            <p className="store-copy">{item.details.description}</p>
        </div>}
        {item && item.images.length > 0 && <div className="product-images">{item.images.map((id, index) => <div key={id}>
            <Image unoptimized src={'/seller-api/v1' + path + '/' + item._id + '/images/' + id} width={128} height={128} alt={'Product image ' + (index + 1)} />
            {draft && editable && <button className="secondary" disabled={busy || product.tryOn?.imageId === id} onClick={() => void run(async () => {
                await sellerRequest(path + '/' + item._id + '/images/' + id, 'DELETE', { revision: item.revision });
                return item._id;
            })}>Remove image</button>}
        </div>)}</div>}
        {item && draft && editable && <div className="onboarding-fields">
            <label>Product image<input type="file" accept=".png,.jpg,.jpeg" onChange={event => setMediaFile(event.target.files?.[0])} /></label>
            <button className="secondary" disabled={!mediaFile || item.images.length >= 8 || busy} onClick={() => void run(async () => {
                if (!mediaFile || mediaFile.size > 512 * 1024) throw new Error('Choose a PNG or JPEG up to 512 KiB.');
                await sellerRequest(path + '/' + item._id + '/images', 'POST', {
                    revision: item.revision, mime: mediaFile.type, contents: await fileBase64(mediaFile),
                });
                return item._id;
            })}>Upload image</button>
            <small>Video uploads require a configured media provider.</small>
        </div>}
        {item && editable && <>
            <div className="theme-options">
                {item.status === 'draft' && <button className="secondary" disabled={busy} onClick={() => transition('submit')}>Submit for approval</button>}
                {item.status === 'approved' && <>
                    {owner && <button className="secondary" disabled={busy} onClick={() => transition('publish')}>Publish</button>}
                    <button className="secondary" disabled={busy} onClick={() => transition('edit')}>Return to draft</button>
                </>}
                {item.status === 'published' && owner && <button className="secondary" disabled={busy} onClick={() => transition('unpublish')}>Unpublish</button>}
                {item.status === 'archived' ? <button className="secondary" disabled={busy} onClick={() => transition('restore')}>Restore as draft</button> :
                    (item.status !== 'published' || owner) && <button className="secondary" disabled={busy} onClick={() => transition('archive')}>Archive</button>}
            </div>
            <div className="onboarding-fields">
                <label>Duplicate with SKU<input value={copySku} onChange={event => setCopySku(event.target.value)} maxLength={64} /></label>
                <button className="secondary" disabled={busy || !copySku.trim()} onClick={() => void run(async () =>
                    z.object({ id: z.string() }).parse(await sellerRequest(path + '/' + item._id + '/duplicate', 'POST', { sku: copySku })).id
                )}>Duplicate listing</button>
            </div>
        </>}
    </article>;
}
