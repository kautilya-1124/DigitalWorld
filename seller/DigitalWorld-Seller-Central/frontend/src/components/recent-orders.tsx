'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { displayPrice } from '../lib/catalog';
import { orderPage, stateLabel } from '../lib/orders';
import { sellerRefresh } from '../lib/realtime';
import { sellerRequest } from '../lib/seller-api';

export default function RecentOrders({ merchantId }: { merchantId?: string }) {
    const [orders, setOrders] = useState<ReturnType<typeof orderPage.parse>>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!merchantId) return;
        const controller = new AbortController();
        const load = () => sellerRequest('/merchants/' + encodeURIComponent(merchantId) + '/orders', 'GET', undefined, controller.signal)
            .then(data => { setOrders(orderPage.parse(data)); setFailed(false); })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        const refresh = (event: Event) => {
            const data = (event as CustomEvent<{ merchantId?: string; type?: string }>).detail;
            if (!data || (data.merchantId === merchantId && (data.type === 'order.created' || data.type === 'dashboard.refresh'))) void load();
        };
        void load();
        window.addEventListener(sellerRefresh, refresh);
        return () => { controller.abort(); window.removeEventListener(sellerRefresh, refresh); };
    }, [merchantId]);
    return <article>
        <h3>Recent orders</h3>
        {!merchantId ? <p>No merchant workspace is available.</p> : failed ? <p>Orders are temporarily unavailable.</p>
            : !orders ? <p role="status">Loading orders…</p> : orders.items.length === 0 ?
                <p>{orders.storefrontConfigured ? 'No orders received yet.' : 'The storefront order integration is awaiting configuration.'}</p>
                : <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Total</th><th>Fulfillment</th></tr></thead>
                    <tbody>{orders.items.slice(0, 3).map(item => <tr key={item._id}>
                        <td>{item.externalOrderId}</td><td>{displayPrice(item.totalMinor, item.currency)}</td><td>{stateLabel(item.fulfillment)}</td>
                    </tr>)}</tbody></table></div>}
        <Link className="secondary action-link" href="/dashboard/orders">View order workspace</Link>
    </article>;
}
