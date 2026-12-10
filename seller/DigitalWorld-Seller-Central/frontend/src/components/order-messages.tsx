'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { sellerRefresh } from '../lib/realtime';
import { sellerRequest } from '../lib/seller-api';

const historySchema = z.object({
    items: z.array(z.object({ id: z.string(), sequence: z.number().int(), createdAt: z.iso.datetime(), side: z.enum(['buyer', 'merchant']), body: z.string() })),
    next: z.number().int().nullable(), unread: z.boolean(),
});
type History = z.infer<typeof historySchema>;
export const messagesPath = (merchantId: string) => '/merchants/' + encodeURIComponent(merchantId) + '/messages';

export default function OrderMessages({ merchantId, orderId, onChange }: { merchantId: string; orderId: string; onChange?: () => void }) {
    const path = messagesPath(merchantId) + '/' + encodeURIComponent(orderId);
    const [history, setHistory] = useState<History>();
    const [body, setBody] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pending = useRef<{ clientId: string; body: string } | undefined>(undefined);
    const load = useCallback(async (before?: number, signal?: AbortSignal) => {
        const query = before ? '?before=' + before : '';
        const next = historySchema.parse(await sellerRequest(path + query, 'GET', undefined, signal));
        if (signal?.aborted) return;
        setHistory(previous => {
            if (before && previous?.next !== before) return previous;
            const items = [...new Map([...(before ? previous?.items ?? [] : []), ...next.items].map(item => [item.id, item])).values()]
                .sort((a, b) => a.sequence - b.sequence);
            return { ...next, items };
        });
    }, [path]);

    useEffect(() => {
        const controller = new AbortController();
        const refresh = () => void load(undefined, controller.signal).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        const live = (event: Event) => {
            const detail = (event as CustomEvent<{ merchantId?: string; type?: string; subjectId?: string }>).detail;
            if (!detail || (detail.merchantId === merchantId && detail.type === 'message.received' && detail.subjectId === orderId)) refresh();
        };
        refresh();
        window.addEventListener(sellerRefresh, live);
        return () => { controller.abort(); window.removeEventListener(sellerRefresh, live); };
    }, [load, merchantId, orderId]);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError('');
        try { await action(); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'The message request failed.'); }
        finally { setBusy(false); }
    }
    function send(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const text = body.trim();
        if (!text) return;
        const previous = pending.current;
        const input = previous?.body === text ? previous : { clientId: crypto.randomUUID(), body: text };
        pending.current = input;
        void run(async () => {
            await sellerRequest(path, 'POST', input);
            pending.current = undefined;
            setBody('');
            onChange?.();
            await load();
        });
    }
    const through = history?.items.at(-1)?.sequence;
    return <section className="onboarding-panel">
        <h3>Order conversation</h3>
        {error && <p role="alert">{error}</p>}
        {!history && !error && <p role="status">Loading conversation…</p>}
        {history && history.items.length === 0 && <p>No messages for this order yet.</p>}
        {history?.next && <button className="secondary" disabled={busy} onClick={() => void run(() => load(history.next ?? undefined))}>Load earlier messages</button>}
        {Boolean(history?.items.length) && <ol className="order-message-history">
            {history?.items.map(item => <li key={item.id}>
                <strong>{item.side === 'buyer' ? 'Customer' : 'Merchant'}</strong>
                <small><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></small>
                <p>{item.body}</p>
            </li>)}
        </ol>}
        <button className="secondary" disabled={busy} onClick={() => void run(() => load())}>Refresh conversation</button>
        {history?.unread && through && <button className="secondary" disabled={busy} onClick={() => void run(async () => {
            await sellerRequest(path + '/read', 'POST', { through });
            onChange?.();
            await load();
        })}>Mark as read</button>}
        {history && <form className="onboarding-fields" onSubmit={send}>
            <label>Reply<textarea value={body} disabled={busy} onChange={event => setBody(event.target.value)} required maxLength={4000} rows={4} /></label>
            <button className="secondary" disabled={busy || !body.trim()}>Post reply</button>
        </form>}
    </section>;
}
