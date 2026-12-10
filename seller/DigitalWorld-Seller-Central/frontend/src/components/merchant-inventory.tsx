'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { sellerRequest } from '../lib/seller-api';
import { sellerRefresh } from '../lib/realtime';

const balance = z.object({
    _id: z.string(), sku: z.string(), warehouse: z.string(), available: z.number(), reserved: z.number(),
    sold: z.number(), damaged: z.number(), lowThreshold: z.number(), alert: z.enum(['low-stock', 'out-of-stock']).nullable(),
});
const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), next: z.string().nullable() });
const warehouse = z.object({
    _id: z.string(), code: z.string(), name: z.string(),
    address: z.object({ line: z.string(), city: z.string(), state: z.string(), postalCode: z.string() }),
});
const warehousePage = page(warehouse);
const variantPage = page(z.object({ _id: z.string(), sku: z.string(), status: z.string() }));
const journalPage = page(z.object({ _id: z.string(), action: z.string(), quantity: z.number(), note: z.string().optional(), createdAt: z.string() }));
const stockPage = page(balance).extend({ merchantStatus: z.string(), role: z.string() });
const query = (before?: string) => before ? '?' + new URLSearchParams({ before }) : '';

function Inventory({ merchantId }: { merchantId: string }) {
    const path = '/merchants/' + encodeURIComponent(merchantId) + '/inventory';
    const [stock, setStock] = useState<z.infer<typeof stockPage>>();
    const [warehouses, setWarehouses] = useState<z.infer<typeof warehousePage>>();
    const [variants, setVariants] = useState<z.infer<typeof variantPage>>();
    const [history, setHistory] = useState<z.infer<typeof journalPage>>();
    const [warehouseEdit, setWarehouseEdit] = useState<z.infer<typeof warehouse>>();
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();
    const [working, setWorking] = useState(false);
    const [warehouseFilter, setWarehouseFilter] = useState('');
    const [skuSearch, setSkuSearch] = useState('');
    const pendingKey = useRef<{ signature: string; key: string } | undefined>(undefined);
    const editor = stock?.merchantStatus === 'approved' && ['owner', 'manager'].includes(stock.role);

    const loadStock = useCallback(async (before?: string, signal?: AbortSignal) => {
        const search = new URLSearchParams();
        if (before) search.set('before', before);
        if (warehouseFilter) search.set('warehouseId', warehouseFilter);
        const data = stockPage.parse(await sellerRequest(path + '?' + search, 'GET', undefined, signal));
        setStock(previous => ({ ...data, items: before ? [...(previous?.items ?? []), ...data.items] : data.items }));
    }, [path, warehouseFilter]);

    const loadOptions = useCallback(async (signal?: AbortSignal) => {
        const [locations, units] = await Promise.all([
            sellerRequest(path + '/warehouses', 'GET', undefined, signal),
            sellerRequest(path + '/variants', 'GET', undefined, signal),
        ]);
        setWarehouses(warehousePage.parse(locations));
        setVariants(variantPage.parse(units));
    }, [path]);

    useEffect(() => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const reload = () => loadStock(undefined, controller.signal).catch(error => {
            if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
        });
        const refresh = (event: Event) => {
            const detail = (event as CustomEvent<{ merchantId?: string; type?: string }>).detail;
            if (!detail || (detail.merchantId === merchantId && detail.type?.startsWith('inventory.'))) {
                clearTimeout(timer);
                timer = setTimeout(() => void reload(), 450);
            }
        };
        void reload();
        window.addEventListener(sellerRefresh, refresh);
        return () => {
            controller.abort();
            clearTimeout(timer);
            window.removeEventListener(sellerRefresh, refresh);
        };
    }, [loadStock, merchantId]);

    useEffect(() => {
        const controller = new AbortController();
        loadOptions(controller.signal).catch(error => {
            if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
        });
        return () => controller.abort();
    }, [loadOptions]);

    async function run(task: () => Promise<void>, success?: string) {
        setWorking(true);
        setMessage(undefined);
        try { await task(); if (success) setMessage({ text: success }); }
        catch (error) { setMessage({ error: true, text: error instanceof Error ? error.message : 'Inventory data is unavailable.' }); }
        finally { setWorking(false); }
    }

    async function loadHistory(before?: string) {
        const data = journalPage.parse(await sellerRequest(path + '/adjustments' + query(before)));
        setHistory(previous => ({ ...data, items: before ? [...(previous?.items ?? []), ...data.items] : data.items }));
    }

    function adjust(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(event.currentTarget));
        const input = { ...form, quantity: Number(form.quantity) };
        const signature = JSON.stringify(input);
        const key = pendingKey.current?.signature === signature ? pendingKey.current.key : window.crypto.randomUUID();
        pendingKey.current = { signature, key };
        void run(async () => {
            await sellerRequest(path + '/adjustments', 'POST', { ...input, key });
            pendingKey.current = undefined;
            await Promise.all([loadStock(), ...(history ? [loadHistory()] : [])]);
        }, 'Inventory adjustment saved.');
    }

    function saveWarehouse(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const { name, code, ...address } = Object.fromEntries(new FormData(event.currentTarget));
        void run(async () => {
            await sellerRequest(path + '/warehouses' + (warehouseEdit ? '/' + warehouseEdit._id : ''), warehouseEdit ? 'PUT' : 'POST', { name, code, address });
            setWarehouseEdit(undefined);
            await loadOptions();
        }, 'Warehouse saved.');
    }

    async function importAdjustments(file?: File) {
        if (!file) return;
        await run(async () => {
            if (file.size > 512 * 1024) throw new Error('Choose a JSON file under 512 KiB.');
            const batch = z.object({ adjustments: z.array(z.unknown()) }).parse(JSON.parse(await file.text()));
            await sellerRequest(path + '/import', 'POST', batch);
            await Promise.all([loadStock(), ...(history ? [loadHistory()] : [])]);
        }, 'Inventory adjustments imported.');
    }

    return <div className="inventory-layout">
        <article>
            <h3>Warehouse balances</h3>
            {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
            {stock?.merchantStatus === 'onboarding' && <p>Merchant approval is required to manage inventory.</p>}
            <div className="catalog-actions">
                <label>Warehouse<select value={warehouseFilter} onChange={event => setWarehouseFilter(event.target.value)}>
                    <option value="">All warehouses</option>
                    {warehouses?.items.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
                </select></label>
                <a href={'/seller-api/v1' + path + '/export'}>Export balances</a>
                {editor && <label>Import adjustment JSON<input type="file" accept=".json,application/json" disabled={working} onChange={event => {
                    void importAdjustments(event.target.files?.[0]);
                    event.currentTarget.value = '';
                }} /></label>}
            </div>
            {!stock && !message && <p role="status">Loading inventory…</p>}
            {stock?.items.length === 0 && <p>No stock positions for these filters. Add a variant and a warehouse to start.</p>}
            {Boolean(stock?.items.length) && <div className="table-wrap"><table>
                <thead><tr>{['SKU', 'Warehouse', 'Available', 'Reserved', 'Sold', 'Damaged', 'Threshold', 'Status'].map(value =>
                    <th scope="col" key={value}>{value}</th>)}</tr></thead>
                <tbody>{stock?.items.map(item => <tr key={item._id}>
                    <td>{item.sku}</td><td>{item.warehouse}</td><td>{item.available}</td><td>{item.reserved}</td>
                    <td>{item.sold}</td><td>{item.damaged}</td><td>{item.lowThreshold}</td>
                    <td>{item.alert === 'low-stock' ? 'Low stock' : item.alert === 'out-of-stock' ? 'Out of stock' : 'In stock'}</td>
                </tr>)}</tbody>
            </table></div>}
            {stock?.next && <button className="secondary" disabled={working} onClick={() => void run(() => loadStock(stock.next ?? undefined))}>Load more balances</button>}
        </article>
        {editor && <>
            <article>
                <h3>Adjust inventory</h3>
                <form className="catalog-actions" onSubmit={event => {
                    event.preventDefault();
                    void run(async () => setVariants(variantPage.parse(await sellerRequest(path + '/variants?' + new URLSearchParams(skuSearch.trim() ? { sku: skuSearch.trim() } : {})))));
                }}>
                    <label>Find variant by exact SKU<input value={skuSearch} onChange={event => setSkuSearch(event.target.value)} /></label>
                    <button className="secondary" disabled={working}>Find variant</button>
                </form>
                <form className="onboarding-fields" onSubmit={adjust}>
                    <label>Variant<select name="variantId" required><option value="">Choose variant</option>
                        {variants?.items.map(item => <option key={item._id} value={item._id}>{item.sku}</option>)}
                    </select></label>
                    <label>Warehouse<select name="warehouseId" required><option value="">Choose warehouse</option>
                        {warehouses?.items.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
                    </select></label>
                    <label>Adjustment<select name="action">
                        <option value="receive">Receive stock</option><option value="remove">Remove available stock</option>
                        <option value="damage">Mark damaged</option><option value="repair">Return from damaged stock</option><option value="threshold">Set low-stock threshold</option>
                    </select></label>
                    <label>Quantity<input name="quantity" type="number" min={0} max={1000000} required /></label>
                    <label>Reason<input name="note" maxLength={250} /></label>
                    <button className="secondary" disabled={working || !variants?.items.length || !warehouses?.items.length}>Save adjustment</button>
                </form>
            </article>
            <article>
                <h3>Warehouses</h3>
                {warehouses?.items.map(item => <div className="staff-row" key={item._id}>
                    <span>{item.name} · {item.code}</span><button className="secondary" onClick={() => setWarehouseEdit(item)}>Edit warehouse</button>
                </div>)}
                {warehouses?.next && <button className="secondary" disabled={working} onClick={() => void run(async () => {
                    const next = warehousePage.parse(await sellerRequest(path + '/warehouses' + query(warehouses.next ?? undefined)));
                    setWarehouses({ ...next, items: [...warehouses.items, ...next.items] });
                })}>Load more warehouses</button>}
                <form className="onboarding-fields" key={warehouseEdit?._id ?? 'new-warehouse'} onSubmit={saveWarehouse}>
                    <label>Warehouse name<input name="name" defaultValue={warehouseEdit?.name ?? ''} required maxLength={160} /></label>
                    <label>Warehouse code<input name="code" defaultValue={warehouseEdit?.code ?? ''} required minLength={2} maxLength={64} /></label>
                    <label>Street address<input name="line" defaultValue={warehouseEdit?.address.line ?? ''} required maxLength={160} /></label>
                    <label>City<input name="city" defaultValue={warehouseEdit?.address.city ?? ''} required maxLength={160} /></label>
                    <label>State<input name="state" defaultValue={warehouseEdit?.address.state ?? ''} required maxLength={160} /></label>
                    <label>PIN code<input name="postalCode" defaultValue={warehouseEdit?.address.postalCode ?? ''} required pattern="[0-9]{6}" /></label>
                    <button className="secondary" disabled={working}>{warehouseEdit ? 'Save warehouse' : 'Add warehouse'}</button>
                    {warehouseEdit && <button className="secondary" type="button" onClick={() => setWarehouseEdit(undefined)}>Cancel edit</button>}
                </form>
            </article>
        </>}
        <article>
            <h3>Adjustment history</h3>
            {!history && <button className="secondary" disabled={working} onClick={() => void run(() => loadHistory())}>Load adjustment history</button>}
            {history?.items.length === 0 && <p>No adjustments have been recorded.</p>}
            {history?.items.map(item => <p key={item._id}>{item.action} · {item.quantity} · <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
                {item.note && ' · ' + item.note}</p>)}
            {history?.next && <button className="secondary" disabled={working} onClick={() => void run(() => loadHistory(history.next ?? undefined))}>Load earlier adjustments</button>}
        </article>
    </div>;
}

export default function MerchantInventory({ merchants }: { merchants: { id: string; name: string }[] }) {
    const [active, setActive] = useState(merchants[0]?.id ?? '');
    if (!active) return <article><p>No active merchant workspace is available.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={active} onChange={event => setActive(event.target.value)}>
            {merchants.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}
        </select></label>}
        <Inventory merchantId={active} key={active} />
    </>;
}
