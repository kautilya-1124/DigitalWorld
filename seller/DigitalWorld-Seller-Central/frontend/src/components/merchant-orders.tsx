'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayPrice } from '../lib/catalog';
import { fulfillment, orderDetail, orderPage, payment, stateLabel } from '../lib/orders';
import { sellerRefresh } from '../lib/realtime';
import { sellerRequest } from '../lib/seller-api';
import OrderShipments from './order-shipments';
import OrderReturn from './order-return';
import OrderMessages from './order-messages';

type Row = z.infer<typeof orderPage>['items'][number];

function Orders({ merchantId, role }: { merchantId: string; role: string }) {
    const path = '/merchants/' + encodeURIComponent(merchantId) + '/orders';
    const [criteria, setCriteria] = useState('');
    const [result, setResult] = useState<z.infer<typeof orderPage>>();
    const [selected, setSelected] = useState<string[]>([]);
    const [active, setActive] = useState<z.infer<typeof orderDetail>>();
    const [conversationOrder, setConversationOrder] = useState<string>();
    const [loading, setLoading] = useState(true);
    const [pending, setPending] = useState(false);
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();
    const [cancelReason, setCancelReason] = useState('');
    const [invoice, setInvoice] = useState('');

    const load = useCallback(async (before?: string, signal?: AbortSignal) => {
        const query = new URLSearchParams(criteria);
        if (before) query.set('before', before);
        const page = orderPage.parse(await sellerRequest(path + '?' + query, 'GET', undefined, signal));
        if (!signal?.aborted) {
            setResult(previous => ({ ...page, items: before ? [...(previous?.items ?? []), ...page.items] : page.items }));
            setLoading(false);
        }
    }, [criteria, path]);

    useEffect(() => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const onFailure = (failure: Error) => {
            if (!controller.signal.aborted) { setMessage({ error: true, text: failure.message }); setLoading(false); }
        };
        void load(undefined, controller.signal).catch(onFailure);
        const refresh = (event: Event) => {
            const detail = (event as CustomEvent<{ merchantId?: string; type?: string }>).detail;
            if (!detail || (detail.merchantId === merchantId && ['order.created', 'dashboard.refresh', 'payment.updated'].includes(detail.type ?? ''))) {
                clearTimeout(timer);
                timer = setTimeout(() => void load(undefined, controller.signal).catch(onFailure), 450);
            }
        };
        window.addEventListener(sellerRefresh, refresh);
        return () => { controller.abort(); clearTimeout(timer); window.removeEventListener(sellerRefresh, refresh); };
    }, [load, merchantId]);

    async function run(action: () => Promise<void>, success?: string) {
        setPending(true);
        setMessage(undefined);
        try { await action(); if (success) setMessage({ text: success }); }
        catch (error) { setMessage({ error: true, text: error instanceof Error ? error.message : 'Order update failed.' }); }
        finally { setPending(false); }
    }

    function apply(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const params = new URLSearchParams();
        new FormData(event.currentTarget).forEach((data, key) => {
            const value = String(data).trim();
            if (value) params.set(key, key === 'from' ? value + 'T00:00:00.000Z' : key === 'through' ? value + 'T23:59:59.999Z' : value);
        });
        setSelected([]);
        setLoading(params.toString() !== criteria);
        setMessage(undefined);
        setCriteria(params.toString());
    }

    function move(action: 'accept' | 'pack' | 'cancel', rows: Row[], single?: boolean) {
        if (action === 'cancel' && !window.confirm('Cancel this order and return its stock?')) return;
        void run(async () => {
            await sellerRequest(path + '/actions', 'POST', { items: rows.map(item => ({
                id: item._id, revision: item.revision, action,
                ...(action === 'cancel' && { reason: cancelReason }),
                ...(action === 'pack' && single && invoice.trim() && { invoiceReference: invoice.trim() }),
            })) });
            setSelected([]);
            setCancelReason('');
            setInvoice('');
            await load();
            if (active) setActive(orderDetail.parse(await sellerRequest(path + '/' + active._id)));
        }, 'Order status updated.');
    }

    const selection = result?.items.filter(row => selected.includes(row._id)) ?? [];
    const canAccept = (item: Row) => item.fulfillment === 'awaiting-acceptance' && (item.paymentMethod === 'cod' || item.payment === 'paid');
    return <>
        <article>
            <h3>Seller orders</h3>
            {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
            <form className="catalog-filters" onSubmit={apply}>
                <label>Checkout reference<input name="q" maxLength={100} /></label>
                <label>Fulfillment<select name="fulfillment"><option value="">All statuses</option>
                    {fulfillment.options.map(value => <option value={value} key={value}>{stateLabel(value)}</option>)}</select></label>
                <label>Payment<select name="payment"><option value="">All statuses</option>
                    {payment.options.map(value => <option value={value} key={value}>{stateLabel(value)}</option>)}</select></label>
                <label>From (UTC)<input type="date" name="from" /></label><label>Through (UTC)<input type="date" name="through" /></label>
                <button className="secondary">Apply filters</button>
            </form>
            {role !== 'staff' && <p><a className="secondary action-link" href={'/seller-api/v1' + path + '/export'}>Export order CSV</a></p>}
            {loading ? <p role="status">Loading orders…</p> : result?.items.length === 0 && <p>
                {result.storefrontConfigured ? 'No orders match these filters.' : 'Connect a storefront order source to receive orders.'}
            </p>}
            {Boolean(result?.items.length) && <div className="table-wrap"><table>
                <thead><tr>{['Select', 'Reference', 'Total', 'Payment', 'Fulfillment', 'Received'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>{result?.items.map(item => <tr key={item._id}>
                    <td><input type="checkbox" aria-label={'Select order ' + item.externalOrderId} checked={selected.includes(item._id)}
                        onChange={event => setSelected(previous => event.target.checked ? [...previous, item._id] : previous.filter(id => id !== item._id))} /></td>
                    <td><button className="secondary" onClick={() => void run(async () => {
                        setActive(orderDetail.parse(await sellerRequest(path + '/' + item._id)));
                        setInvoice('');
                        setCancelReason('');
                    })}>{item.externalOrderId}</button></td>
                    <td>{displayPrice(item.totalMinor, item.currency)}</td><td>{stateLabel(item.payment)}</td><td>{stateLabel(item.fulfillment)}</td>
                    <td><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString()}</time></td>
                </tr>)}</tbody>
            </table></div>}
            {selection.length > 0 && <div className="catalog-actions">
                <button className="secondary" disabled={pending || selection.length > 25 || selection.some(item => !canAccept(item))}
                    onClick={() => move('accept', selection)}>Accept selected</button>
                <button className="secondary" disabled={pending || selection.length > 25 || selection.some(item => item.fulfillment !== 'accepted')}
                    onClick={() => move('pack', selection)}>Mark selected packed</button>
            </div>}
            {result?.next && <button className="secondary" disabled={pending} onClick={() => void run(() => load(result.next ?? undefined))}>Load more orders</button>}
        </article>
        {active && <article className="onboarding-panel">
            <h3>Order {active.externalOrderId}</h3>
            <p>{stateLabel(active.fulfillment)} · {stateLabel(active.payment)}</p>
            <ul>{active.lines.map(line => <li key={line.sku}>{line.name} · {line.sku} · {line.quantity} × {displayPrice(line.unitPriceMinor, active.currency)}
                {!!line.discountMinor && <> · {displayPrice(line.discountMinor, active.currency)} discount</>}</li>)}</ul>
            {active.promotion && active.discountMinor !== undefined && <p>{active.promotion.name} applied {displayPrice(active.discountMinor, active.currency)} in discounts.</p>}
            {active.recipient && <address>{active.recipient.name}<br />{active.recipient.line}<br />
                {active.recipient.city}, {active.recipient.state} {active.recipient.postalCode}, {active.recipient.country}<br />{active.recipient.phone}</address>}
            {active.invoiceReference && <p>Invoice reference {active.invoiceReference}</p>}
            <h4>Fulfillment history</h4>
            <ul>{active.history.map((entry, index) => <li key={entry.at + index}>{stateLabel(entry.state)} · {new Date(entry.at).toLocaleString()}
                {entry.reason && ' · ' + entry.reason}</li>)}</ul>
            {['packed', 'shipped', 'delivered', 'return-to-origin'].includes(active.fulfillment) && <OrderShipments key={active._id}
                orderPath={path + '/' + active._id} fulfillment={active.fulfillment} revision={active.revision} updated={async () => {
                    setActive(orderDetail.parse(await sellerRequest(path + '/' + active._id)));
                    await load();
                }} />}
            {['delivered', 'return-to-origin'].includes(active.fulfillment) && <OrderReturn key={active._id}
                path={path + '/' + active._id + '/return'} canManage={role !== 'staff'} orderTotal={active.totalMinor} currency={active.currency} />}
            <button className="secondary" aria-expanded={conversationOrder === active._id} onClick={() =>
                setConversationOrder(current => current === active._id ? undefined : active._id)}>
                {conversationOrder === active._id ? 'Hide order conversation' : 'Open order conversation'}
            </button>
            {conversationOrder === active._id && <OrderMessages key={active._id} merchantId={merchantId} orderId={active._id} />}
            <div className="onboarding-fields">
                {canAccept(active) && <button className="secondary" disabled={pending} onClick={() => move('accept', [active], true)}>Accept order</button>}
                {active.fulfillment === 'awaiting-acceptance' && !canAccept(active) && <p>Online payment verification is required before accepting the order.</p>}
                {active.fulfillment === 'accepted' && <>
                    <label>Invoice reference<input value={invoice} maxLength={100} onChange={event => setInvoice(event.target.value)} /></label>
                    <button className="secondary" disabled={pending} onClick={() => move('pack', [active], true)}>Mark packed</button>
                </>}
                {role !== 'staff' && active.payment !== 'paid' && ['awaiting-acceptance', 'accepted', 'packed'].includes(active.fulfillment) && <>
                    <label>Cancellation reason<textarea value={cancelReason} maxLength={400} onChange={event => setCancelReason(event.target.value)} /></label>
                    <button className="secondary" disabled={pending || cancelReason.trim().length < 3} onClick={() => move('cancel', [active], true)}>Cancel order</button>
                </>}
                <button className="secondary" onClick={() => { setActive(undefined); setConversationOrder(undefined); }}>Close order details</button>
            </div>
        </article>}
    </>;
}

export default function MerchantOrders({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const [active, setActive] = useState(merchants[0]?.id ?? '');
    const merchant = merchants.find(item => item.id === active);
    if (!merchant) return <article><p>No active merchant workspace is available.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={active} onChange={event => setActive(event.target.value)}>
            {merchants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        <Orders merchantId={active} role={merchant.role} key={active} />
    </>;
}
