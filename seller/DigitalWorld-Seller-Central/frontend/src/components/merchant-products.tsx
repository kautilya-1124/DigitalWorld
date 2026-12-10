'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice, listing, marketplace, optionsSchema, productStatus, type CatalogOptions, type Listing } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';
import { sellerRefresh } from '../lib/realtime';

const ProductEditor = dynamic(() => import('./product-editor'));
const ProductVariants = dynamic(() => import('./product-variants'));
const pageSchema = z.object({
    items: z.array(listing), total: z.number(), page: z.number(),
    merchantStatus: z.string(), role: z.string(), brands: z.array(z.string()),
});

function Listings({ merchantId }: { merchantId: string }) {
    const path = '/merchants/' + encodeURIComponent(merchantId) + '/products';
    const [filters, setFilters] = useState('');
    const [page, setPage] = useState(1);
    const [result, setResult] = useState<z.infer<typeof pageSchema>>();
    const [options, setOptions] = useState<CatalogOptions>();
    const [selection, setSelection] = useState<string[]>([]);
    const [editor, setEditor] = useState<Listing | null>();
    const [reload, setReload] = useState(0);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [exportPage, setExportPage] = useState(1);

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const refresh = (event: Event) => {
            const detail = (event as CustomEvent<{ merchantId?: string; type?: string }>).detail;
            if (!detail || (detail.merchantId === merchantId && detail.type?.startsWith('product.'))) {
                clearTimeout(timer);
                timer = setTimeout(() => setReload(value => value + 1), 450);
            }
        };
        window.addEventListener(sellerRefresh, refresh);
        return () => {
            clearTimeout(timer);
            window.removeEventListener(sellerRefresh, refresh);
        };
    }, [merchantId]);

    useEffect(() => {
        const controller = new AbortController();
        sellerRequest('/catalog/options', 'GET', undefined, controller.signal)
            .then(value => setOptions(optionsSchema.parse(value)))
            .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
        return () => controller.abort();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const query = new URLSearchParams(filters);
        query.set('page', String(page));
        setLoading(true);
        sellerRequest(path + '?' + query, 'GET', undefined, controller.signal)
            .then(value => {
                setResult(pageSchema.parse(value));
                setLoading(false);
            })
            .catch(error => {
                if (!controller.signal.aborted) { setMessage(error.message); setLoading(false); }
            });
        return () => controller.abort();
    }, [filters, page, path, reload]);

    const refresh = () => {
        setSelection([]);
        setReload(value => value + 1);
    };
    const editable = result?.merchantStatus === 'approved' && ['owner', 'manager'].includes(result.role);

    function applyFilters(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const params = new URLSearchParams();
        new FormData(event.currentTarget).forEach((value, key) => {
            if (typeof value === 'string' && value.trim()) params.set(key, value.trim());
        });
        setMessage('');
        setSelection([]);
        setPage(1);
        setFilters(params.toString());
        setEditor(undefined);
    }

    async function run(task: () => Promise<void>) {
        setBusy(true);
        setMessage('');
        try { await task(); }
        catch (error) { setMessage(error instanceof Error ? error.message : 'Listing action failed.'); }
        finally { setBusy(false); }
    }

    function afterChange(id?: string) {
        void run(async () => {
            if (id) {
                setEditor(z.object({ item: listing }).parse(await sellerRequest(path + '/' + id)).item);
            } else {
                setEditor(undefined);
            }
            refresh();
        });
    }

    async function importProducts(file?: File) {
        if (!file) return;
        await run(async () => {
            if (file.size > 900 * 1024) throw new Error('Choose a listing JSON file under 900 KiB.');
            const payload = z.object({ products: z.array(z.unknown()) }).parse(JSON.parse(await file.text()));
            const response = z.object({ created: z.number() }).parse(await sellerRequest(path + '/import', 'POST', payload));
            refresh();
            setMessage(response.created + ' product drafts imported.');
        });
    }

    function bulk(action: 'archive' | 'unpublish') {
        if (!window.confirm(action === 'archive' ? 'Archive the selected listings?' : 'Unpublish the selected listings?')) return;
        void run(async () => {
            const items = result?.items.filter(item => selection.includes(item._id)).map(item => ({ id: item._id, revision: item.revision })) ?? [];
            await sellerRequest(path + '/bulk', 'POST', { action, items });
            setEditor(undefined);
            refresh();
        });
    }

    return <>
        <article>
            <h3>Listings</h3>
            {message && <p role="status">{message}</p>}
            {result?.merchantStatus === 'onboarding' && <p>Complete merchant approval to create product drafts.</p>}
            <form className="catalog-filters" onSubmit={applyFilters}>
                <label>Search product name or SKU<input name="q" maxLength={100} /></label>
                <label>Marketplace<select name="marketplace"><option value="">All marketplaces</option>
                    {marketplace.options.map(value => <option key={value}>{value}</option>)}</select></label>
                <label>Status<select name="status"><option value="">All statuses</option>
                    {productStatus.options.map(value => <option key={value}>{value}</option>)}</select></label>
                <label>Brand<select name="brand"><option value="">All brands</option>
                    {result?.brands.map(value => <option key={value}>{value}</option>)}</select></label>
                <label>Category<select name="category"><option value="">All categories</option>
                    {options && Object.values(options.categories).flat().map(value => <option key={value}>{value}</option>)}</select></label>
                <label>Currency<select name="currency"><option value="">All currencies</option>
                    {options?.currencies.map(value => <option key={value}>{value}</option>)}</select></label>
                <label>Sort<select name="sort"><option value="recent">Recently added</option><option value="name">Name</option><option value="price">Price, one currency</option></select></label>
                <button className="secondary">Apply filters</button>
            </form>
            {editable && <div className="catalog-actions">
                <button className="secondary" onClick={() => setEditor(null)}>Create product</button>
                <label>Import product JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
                    void importProducts(event.target.files?.[0]);
                    event.currentTarget.value = '';
                }} /></label>
                <label>Export page<input type="number" min={1} max={1000} value={exportPage} onChange={event => setExportPage(Number(event.target.value) || 1)} /></label>
                <a href={'/seller-api/v1' + path + '/export?page=' + exportPage}>Export JSON</a>
                {selection.length > 0 && <>
                    <button className="secondary" disabled={busy} onClick={() => bulk('archive')}>Archive selected</button>
                    {result?.role === 'owner' && <button className="secondary" disabled={busy} onClick={() => bulk('unpublish')}>Unpublish selected</button>}
                </>}
            </div>}
            {loading ? <p role="status">Loading listings…</p> : result?.items.length === 0 ? <p>No listings match these filters.</p> :
                result && <div className="table-wrap"><table>
                    <thead><tr>{editable && <th scope="col">Select</th>}<th scope="col">Product</th><th scope="col">SKU</th>
                        <th scope="col">Marketplace</th><th scope="col">Price</th><th scope="col">Status</th></tr></thead>
                    <tbody>{result.items.map(item => <tr key={item._id}>
                        {editable && <td><input type="checkbox" aria-label={'Select ' + item.details.name} checked={selection.includes(item._id)}
                            onChange={event => setSelection(values => event.target.checked ? [...values, item._id] : values.filter(id => id !== item._id))} /></td>}
                        <td><button className="secondary" onClick={() => setEditor(item)}>{item.details.name}</button></td>
                        <td>{item.details.sku}</td><td>{item.details.marketplace}</td><td>{displayPrice(item.details.priceMinor, item.details.currency)}</td><td>{item.status}</td>
                    </tr>)}</tbody>
                </table></div>}
            {result && result.total > 25 && <nav className="catalog-actions" aria-label="Listing pages">
                <button className="secondary" disabled={page <= 1 || loading} onClick={() => { setSelection([]); setPage(page - 1); }}>Previous</button>
                <span>Page {page} of {Math.ceil(result.total / 25)}</span>
                <button className="secondary" disabled={page * 25 >= result.total || loading} onClick={() => { setSelection([]); setPage(page + 1); }}>Next</button>
            </nav>}
        </article>
        {editor !== undefined && options && <ProductEditor key={editor?._id + ':' + editor?.revision} item={editor} options={options} path={path}
            editable={editable} owner={result?.role === 'owner'} onChange={afterChange} />}
        {editor && <ProductVariants key={editor._id} item={editor} path={path} editable={editable && editor.status !== 'archived'} onChange={afterChange} />}
    </>;
}

export default function MerchantProducts({ merchants }: { merchants: { id: string; name: string }[] }) {
    const [active, setActive] = useState(merchants[0]?.id ?? '');
    if (!active) return <article><p>No active merchant workspace is available.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={active} onChange={event => setActive(event.target.value)}>
            {merchants.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}
        </select></label>}
        <Listings merchantId={active} key={active} />
    </>;
}
