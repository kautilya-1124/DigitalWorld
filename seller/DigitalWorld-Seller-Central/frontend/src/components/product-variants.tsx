'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice, type Listing } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const variantSchema = z.object({
    _id: z.string(), sku: z.string(), status: z.enum(['active', 'inactive']), revision: z.number(),
    barcode: z.string().nullish(), size: z.string().nullish(), color: z.string().nullish(),
    priceMinor: z.number(), currency: z.string(), imageId: z.string().nullish(), storageGb: z.number().nullish(), ramGb: z.number().nullish(),
});
const pageSchema = z.object({ items: z.array(variantSchema), next: z.string().nullable() });
type Variant = z.infer<typeof variantSchema>;

export default function ProductVariants({ item, path, editable, onChange }: { item: Listing; path: string; editable: boolean; onChange: (id: string) => void }) {
    const endpoint = path + '/' + item._id + '/variants';
    const [rows, setRows] = useState<z.infer<typeof pageSchema>>();
    const [editing, setEditing] = useState<Variant | null>();
    const [feedback, setFeedback] = useState<{ error?: boolean; text: string }>();
    const [pending, setPending] = useState(false);

    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const query = before ? '?' + new URLSearchParams({ before }) : '';
        const data = pageSchema.parse(await sellerRequest(endpoint + query, 'GET', undefined, signal));
        setRows(previous => ({ ...data, items: before ? [...(previous?.items ?? []), ...data.items] : data.items }));
    }, [endpoint]);

    useEffect(() => {
        const abort = new AbortController();
        load(undefined, abort.signal).catch(error => {
            if (!abort.signal.aborted) setFeedback({ error: true, text: error.message });
        });
        return () => abort.abort();
    }, [load]);

    async function run(action: () => Promise<void>) {
        setPending(true);
        setFeedback(undefined);
        try { await action(); }
        catch (error) { setFeedback({ error: true, text: error instanceof Error ? error.message : 'Variant could not be saved.' }); }
        finally { setPending(false); }
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const read = (key: string) => String(data.get(key) ?? '').trim();
        const number = (key: string) => read(key) ? Number(read(key)) : null;
        const fields = {
            barcode: read('barcode') || null, size: read('size'), color: read('color'), storageGb: number('storageGb'), ramGb: number('ramGb'),
            priceMinor: number('priceMinor'), currency: item.details.currency, imageId: read('imageId') || null, status: read('status'),
        };
        await run(async () => {
            if (editing) {
                await sellerRequest(endpoint + '/' + editing._id, 'PUT', { ...fields, revision: editing.revision });
            } else {
                await sellerRequest(endpoint, 'POST', { ...fields, code: read('code') });
            }
            setEditing(undefined);
            await load();
            setFeedback({ text: 'Variant saved.' });
            onChange(item._id);
        });
    }

    return <article className="onboarding-panel">
        <h3>Product variants</h3>
        {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
        {rows?.items.length === 0 && <p>No variants have been configured.</p>}
        {rows?.items.map(variant => <div className="staff-row" key={variant._id}>
            <strong>{variant.sku}</strong><span>{[variant.size, variant.color, variant.storageGb && variant.storageGb + ' GB', variant.ramGb && variant.ramGb + ' GB RAM'].filter(Boolean).join(' · ')}</span>
            <span>{displayPrice(variant.priceMinor, variant.currency)}</span><span>{variant.status}</span>
            {editable && <button className="secondary" disabled={pending} onClick={() => setEditing(variant)}>Edit variant</button>}
        </div>)}
        {rows?.next && <button className="secondary" disabled={pending} onClick={() => void run(() => load(rows.next ?? undefined))}>Load more variants</button>}
        {editable && editing === undefined && <button className="secondary" onClick={() => setEditing(null)}>Add variant</button>}
        {editable && editing !== undefined && <form className="onboarding-fields" key={editing?._id ?? 'new-variant'} onSubmit={save}>
            {!editing && <label>Variant code<input required name="code" minLength={2} maxLength={64} /></label>}
            <label>Barcode<input name="barcode" inputMode="numeric" pattern="[0-9]{8,14}" defaultValue={editing?.barcode ?? ''} /></label>
            <label>Size<input name="size" maxLength={40} defaultValue={editing?.size ?? ''} /></label>
            <label>Colour<input name="color" maxLength={40} defaultValue={editing?.color ?? ''} /></label>
            {item.details.marketplace === 'DIGITALWORLD' && <>
                <label>Storage in GB<input name="storageGb" type="number" min={1} max={32768} defaultValue={editing?.storageGb ?? ''} /></label>
                <label>RAM in GB<input name="ramGb" type="number" min={1} max={1024} defaultValue={editing?.ramGb ?? ''} /></label>
            </>}
            <label>Price in minor units ({item.details.currency})<input name="priceMinor" type="number" min={0} max={1000000000}
                required defaultValue={editing?.priceMinor ?? item.details.priceMinor} /></label>
            <label>Variant image<select name="imageId" defaultValue={editing?.imageId ?? ''}><option value="">Use the product image</option>
                {item.images.map((id, index) => <option value={id} key={id}>Image {index + 1}</option>)}
            </select></label>
            <label>Status<select name="status" defaultValue={editing?.status ?? 'active'}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
            <div className="theme-options"><button className="secondary" disabled={pending}>Save variant</button>
                <button className="secondary" type="button" disabled={pending} onClick={() => setEditing(undefined)}>Cancel</button></div>
        </form>}
    </article>;
}
