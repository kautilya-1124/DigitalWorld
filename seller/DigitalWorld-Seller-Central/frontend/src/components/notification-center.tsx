'use client';

import { io } from 'socket.io-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { merchantEvent, sellerRefresh } from '../lib/realtime';
import { SellerApiError, sellerRequest } from '../lib/seller-api';

const eventsPage = z.object({ items: z.array(merchantEvent), next: z.string().nullable() });
const labels: Record<string, string> = {
    'order.created': 'New order', 'product.review.updated': 'Product review updated',
    'inventory.updated': 'Stock updated', 'product.price.updated': 'Product price updated', 'competitor.price.updated': 'Comparable competitor price changed',
    'payment.updated': 'Payment status updated', 'return.requested': 'Return requested',
    'message.received': 'New customer message', 'inventory.low_stock': 'Low stock alert',
    'merchant.verification.updated': 'Merchant verification updated', 'dashboard.refresh': 'Workspace updated',
};

export default function NotificationCenter({ merchants }: { merchants: { id: string; name: string }[] }) {
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState(merchants[0]?.id ?? '');
    const [status, setStatus] = useState<'Connecting' | 'Live' | 'Offline'>('Connecting');
    const [events, setEvents] = useState<z.infer<typeof eventsPage>>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const seen = useRef(new Set<string>());
    const active = useRef(selected);

    const load = useCallback(async (merchantId: string, before?: string, signal?: AbortSignal) => {
        const path = '/merchants/' + encodeURIComponent(merchantId) + '/events' + (before ? '?' + new URLSearchParams({ before }) : '');
        const data = eventsPage.parse(await sellerRequest(path, 'GET', undefined, signal));
        if (active.current !== merchantId || signal?.aborted) return;
        setEvents(previous => {
            const merged = new Map((before ? [...(previous?.items ?? []), ...data.items] : data.items).map(item => [item.id, item]));
            return { ...data, items: [...merged.values()] };
        });
    }, []);

    useEffect(() => {
        if (!selected) return;
        const controller = new AbortController();
        const socket = io({
            path: '/seller-socket', addTrailingSlash: false, transports: ['websocket'],
            autoConnect: false, timeout: 8000, reconnectionDelay: 1500, reconnectionAttempts: 3,
        });
        let fetchUpdates: ReturnType<typeof setTimeout> | undefined;
        let sessionExpired = false;
        const reload = async () => {
            if (sessionExpired) return;
            setError('');
            try {
                await load(selected, undefined, controller.signal);
            } catch (failure) {
                if (controller.signal.aborted) return;
                if (failure instanceof SellerApiError && failure.status === 401) {
                    sessionExpired = true;
                    socket.disconnect();
                    setStatus('Offline');
                    setError('Your session ended. Sign in again to receive notifications.');
                    return;
                }
                setError(failure instanceof Error ? failure.message : 'Unable to load notifications.');
            }
        };
        // Let transient mounts finish before opening a connection.
        const start = setTimeout(() => {
            void reload().then(() => {
                if (!controller.signal.aborted && !sessionExpired) socket.connect();
            });
        }, 250);
        socket.on('connect', () => {
            setStatus('Live');
            void reload();
            window.dispatchEvent(new CustomEvent(sellerRefresh));
        });
        socket.on('connect_error', () => setStatus('Offline'));
        socket.on('disconnect', () => setStatus('Offline'));
        socket.on('merchant-event', (untrusted: unknown) => {
            const event = merchantEvent.safeParse(untrusted);
            if (!event.success || seen.current.has(event.data.id)) return;
            if (seen.current.size >= 500) seen.current.clear();
            seen.current.add(event.data.id);
            window.dispatchEvent(new CustomEvent(sellerRefresh, { detail: event.data }));
            if (event.data.merchantId !== selected) return;
            clearTimeout(fetchUpdates);
            fetchUpdates = setTimeout(reload, 650);
        });
        return () => {
            controller.abort();
            clearTimeout(start);
            clearTimeout(fetchUpdates);
            socket.removeAllListeners();
            socket.disconnect();
        };
    }, [attempt, load, selected]);

    async function older() {
        if (!events?.next) return;
        setBusy(true);
        try { await load(selected, events.next); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to load more notifications.'); }
        finally { setBusy(false); }
    }

    return <div className="notification" onKeyDown={event => {
        if (open && event.key === 'Escape') {
            setOpen(false);
            event.currentTarget.querySelector('button')?.focus();
        }
    }}>
        <button className="icon" aria-label="Notifications" aria-expanded={open} onClick={() => setOpen(value => !value)}>♧</button>
        {open && <section className="dropdown notice notification-center" aria-label="Merchant notifications">
            <h3>Notifications</h3>
            {merchants.length === 0 ? <p>No active merchant memberships.</p> : <>
                {merchants.length > 1 && <label>Merchant<select value={selected} onChange={event => {
                    active.current = event.target.value;
                    setSelected(event.target.value);
                    setEvents(undefined);
                    setStatus('Connecting');
                }}>{merchants.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}</select></label>}
                <p>Connection · {status}</p>
                {error && <p role="alert">{error}</p>}
                {status !== 'Live' && <button onClick={() => { setStatus('Connecting'); setAttempt(value => value + 1); }}>Retry updates</button>}
                {!events && !error && <p role="status">Loading notifications…</p>}
                {events?.items.length === 0 && <p>No notifications yet.</p>}
                {events && <ul>{events.items.map(event => <li key={event.id}>
                    <b>{labels[event.type] ?? 'Merchant update'}</b><time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString()}</time>
                </li>)}</ul>}
                {events?.next && <button disabled={busy} onClick={() => void older()}>Load earlier notifications</button>}
            </>}
            <button onClick={() => setOpen(false)}>Close</button>
        </section>}
    </div>;
}
