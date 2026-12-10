'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { displayExactPrice } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';

const minor = z.string().regex(/^-?\d+$/);
const summary = z.object({
    currency: z.enum(['INR', 'USD', 'EUR', 'GBP']),
    orders: z.number(), delivered: z.number(), captures: z.number(),
    orderedMinor: minor, capturedMinor: minor, earningsGrossMinor: minor, refundMinor: minor,
    commissionMinor: minor, feesMinor: minor, shippingMinor: minor, netMinor: minor,
});
const reportSchema = z.object({
    from: z.iso.date(), to: z.iso.date(), totals: z.array(summary), daily: z.array(summary.extend({ date: z.iso.date() })),
});
type Summary = z.infer<typeof summary>;
type Money = keyof Pick<Summary, 'orderedMinor' | 'capturedMinor' | 'earningsGrossMinor' | 'refundMinor' |
    'commissionMinor' | 'feesMinor' | 'shippingMinor' | 'netMinor'>;
const columns: [Money, string][] = [
    ['orderedMinor', 'Order value'], ['capturedMinor', 'Captured value'], ['earningsGrossMinor', 'Posted earnings gross'],
    ['refundMinor', 'Ledger refunds'], ['commissionMinor', 'Net commission'], ['feesMinor', 'Fees'], ['shippingMinor', 'Shipping deductions'],
    ['netMinor', 'Net ledger activity'],
];
function ReportTable({ rows, daily }: { rows: (Summary & { date?: string })[]; daily: boolean }) {
    return <div className="table-wrap" role="region" aria-label={daily ? 'Daily activity table' : 'Currency totals table'} tabIndex={0}><table>
        <thead><tr>
            {daily && <th scope="col">Date (UTC)</th>}<th scope="col">Currency</th>
            <th scope="col">Orders placed</th><th scope="col">Delivered</th><th scope="col">Captured orders</th>
            {columns.map(([field, label]) => <th scope="col" key={field}>{label}</th>)}
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.currency + (row.date ?? '')}>
            {daily && <th scope="row">{row.date}</th>}
            {daily ? <td>{row.currency}</td> : <th scope="row">{row.currency}</th>}
            <td>{row.orders}</td><td>{row.delivered}</td><td>{row.captures}</td>
            {columns.map(([field]) => <td key={field}>{displayExactPrice(row[field], row.currency, 'en-IN')}</td>)}
        </tr>)}</tbody>
    </table></div>;
}

function initialRange() {
    const today = new Date();
    const first = new Date(today.getTime() - 29 * 86_400_000);
    return { from: first.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10) };
}

function Report({ merchantId }: { merchantId: string }) {
    const [range, setRange] = useState(() => ({ ...initialRange(), revision: 0 }));
    const [data, setData] = useState<z.infer<typeof reportSchema>>();
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState('');
    const path = '/merchants/' + encodeURIComponent(merchantId) + '/reports/performance';
    const query = new URLSearchParams({ from: range.from, to: range.to }).toString();
    useEffect(() => {
        const controller = new AbortController();
        void sellerRequest(path + '?' + query, 'GET', undefined, controller.signal)
            .then(result => { if (!controller.signal.aborted) setData(reportSchema.parse(result)); })
            .catch(failure => {
                if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'The report could not be loaded.');
            })
            .finally(() => { if (!controller.signal.aborted) setBusy(false); });
        return () => controller.abort();
    }, [path, query, range.revision]);

    function apply(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const from = String(form.get('from'));
        const to = String(form.get('to'));
        const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
        if (!(days >= 0 && days < 366)) {
            setError('Select an inclusive date range of at most 366 days.');
            return;
        }
        setError('');
        setData(undefined);
        setBusy(true);
        setRange(previous => ({ from, to, revision: previous.revision + 1 }));
    }

    return <article>
        <h2>Merchant performance</h2>
        <form className="catalog-filters" onSubmit={apply}>
            <label>From date (UTC)<input name="from" type="date" required defaultValue={range.from} /></label>
            <label>To date (UTC)<input name="to" type="date" required defaultValue={range.to} /></label>
            <button className="secondary" disabled={busy}>Run report</button>
        </form>
        {busy && <p role="status">Loading performance report…</p>}
        {error && <p role="alert">{error}</p>}
        {data && <>
            <p>{data.from} to {data.to} UTC. Orders use placement dates and current fulfillment status. Captures use verification dates, and ledger entries use posting dates.</p>
            <a className="secondary action-link" href={'/seller-api/v1' + path + '?' + query + '&format=csv'}>Download performance CSV</a>
            {data.totals.length === 0 ? <p>No activity for this date range.</p> : <>
                <h3>Totals by currency</h3>
                <ReportTable rows={data.totals} daily={false} />
                <h3>Daily activity</h3>
                <ReportTable rows={data.daily} daily />
            </>}
        </>}
    </article>;
}

export default function MerchantReporting({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const eligible = merchants.filter(merchant => ['owner', 'manager'].includes(merchant.role));
    const [selected, setSelected] = useState(eligible[0]?.id ?? '');
    if (!selected) return <article><p>Performance reports require merchant owner or manager access.</p></article>;
    return <>
        {eligible.length > 1 && <label>Merchant workspace<select value={selected} onChange={event => setSelected(event.target.value)}>
            {eligible.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}
        </select></label>}
        <Report key={selected} merchantId={selected} />
    </>;
}
