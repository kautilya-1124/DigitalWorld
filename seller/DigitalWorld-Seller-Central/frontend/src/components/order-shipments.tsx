'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { stateLabel } from '../lib/orders';
import { sellerRequest } from '../lib/seller-api';

const statuses = ['created', 'in-transit', 'delivered', 'failed', 'returning', 'returned'] as const;
const shipments = z.object({
    items: z.array(z.object({
        _id: z.string(), warehouseId: z.string(), courier: z.string(), trackingNumber: z.string(), status: z.enum(statuses),
        revision: z.number(), source: z.string(), history: z.array(z.object({ status: z.enum(statuses), at: z.string(), note: z.string().optional() })),
    })),
    warehouses: z.array(z.object({ _id: z.string(), name: z.string(), code: z.string() })),
    courierProviderConfigured: z.boolean(),
});
const actions: Record<typeof statuses[number], string[]> = {
    created: ['in-transit'], 'in-transit': ['delivered', 'failed', 'returning'], failed: ['in-transit', 'returning'],
    returning: ['returned'], delivered: [], returned: [],
};

export default function OrderShipments({ orderPath, fulfillment, revision, updated }: {
    orderPath: string; fulfillment: string; revision: number; updated: () => Promise<void>;
}) {
    const path = orderPath + '/shipments';
    const [data, setData] = useState<z.infer<typeof shipments>>();
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();
    const [busy, setBusy] = useState(false);
    const load = useCallback(async (signal?: AbortSignal) => {
        const result = shipments.parse(await sellerRequest(path, 'GET', undefined, signal));
        if (!signal?.aborted) setData(result);
    }, [path]);

    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal).catch(error => {
            if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
        });
        return () => controller.abort();
    }, [load]);

    async function run(action: () => Promise<unknown>, success: string) {
        setBusy(true);
        setMessage(undefined);
        try {
            await action();
            await Promise.all([load(), updated()]);
            setMessage({ text: success });
        } catch (failure) {
            setMessage({ error: true, text: failure instanceof Error ? failure.message : 'Shipment update failed.' });
        } finally { setBusy(false); }
    }

    async function create(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        await run(() => sellerRequest(path, 'POST', { ...fields, revision }), 'Shipment recorded.');
    }

    const unassigned = data?.warehouses.filter(location => !data.items.some(item => item.warehouseId === location._id)) ?? [];
    return <section className="onboarding-panel" aria-label="Order shipments">
        <h4>Shipments</h4>
        {!data && !message && <p role="status">Loading shipments…</p>}
        {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
        {data && !data.courierProviderConfigured && <p>Automatic courier booking and tracking require a provider. Record an existing shipment below.</p>}
        {data?.items.map(shipment => <section className="onboarding-fields" key={shipment._id}>
            <h4>{shipment.courier} · {shipment.trackingNumber}</h4>
            <p>{stateLabel(shipment.status)} · {shipment.source === 'manual' ? 'Reported by seller' : 'Reported by provider'}</p>
            <a href={'/seller-api/v1' + path + '/' + shipment._id + '/label'}>Download address label</a>
            <ul>{shipment.history.map((entry, index) => <li key={entry.at + index}>{stateLabel(entry.status)} · {new Date(entry.at).toLocaleString()}
                {entry.note && ' · ' + entry.note}</li>)}</ul>
            {shipment.source === 'manual' && actions[shipment.status].length > 0 && <form className="onboarding-fields" onSubmit={event => {
                event.preventDefault();
                const values = Object.fromEntries(new FormData(event.currentTarget));
                void run(() => sellerRequest(path + '/' + shipment._id + '/status', 'POST', { ...values, revision: shipment.revision }), 'Shipment status updated.');
            }}>
                <label>Next status<select name="status">
                    {actions[shipment.status].map(status => <option key={status} value={status}>{stateLabel(status)}</option>)}
                </select></label>
                <label>Delivery note<input name="note" maxLength={300} /></label>
                <button className="secondary" disabled={busy}>Update shipment</button>
            </form>}
        </section>)}
        {fulfillment === 'packed' && unassigned.length > 0 && <form className="onboarding-fields" onSubmit={create}>
            <label>Pickup location<select required name="warehouseId"><option value="">Select warehouse</option>
                {unassigned.map(location => <option key={location._id} value={location._id}>{location.name}</option>)}
            </select></label>
            <label>Courier<input name="courier" required minLength={2} maxLength={60} /></label>
            <label>Tracking number<input name="trackingNumber" required minLength={3} maxLength={100} /></label>
            <button className="secondary" disabled={busy}>Record shipment</button>
        </form>}
    </section>;
}
