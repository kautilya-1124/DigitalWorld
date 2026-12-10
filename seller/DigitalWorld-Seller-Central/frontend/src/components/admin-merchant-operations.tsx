'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { adminPage, adminPath, enumLabel, recordId, timestamp, useAdminData } from '../lib/admin-api';
import { displayPrice } from '../lib/catalog';

const statuses = ['onboarding', 'approved', 'suspended'] as const;
const returnStates = ['requested', 'approved', 'rejected', 'received', 'refunded'] as const;
const disputeStates = ['open', 'in-review', 'resolved'] as const;
const disputeKinds = ['fulfillment', 'return', 'payment', 'other'] as const;
const disputeOutcomes = ['merchant-favor', 'customer-favor', 'closed-without-action'] as const;
const merchant = z.object({ _id: recordId, name: z.string(), status: z.enum(statuses), adminRevision: z.number().int() });
const returnCase = z.object({ _id: recordId, orderId: recordId, merchantId: recordId, currency: z.string(),
    requestedMinor: z.number(), allocatedMinor: z.number(), state: z.enum(returnStates), createdAt: timestamp });
const dispute = z.object({ _id: recordId, orderId: recordId, merchantId: recordId, kind: z.enum(disputeKinds), state: z.enum(disputeStates),
    outcome: z.enum(disputeOutcomes).optional(), revision: z.number().int() });
const merchantPage = adminPage(merchant);
const returnsPage = adminPage(returnCase);
const disputesPage = adminPage(dispute);

function useFilter(field: string) {
    const [filter, setFilter] = useState('');
    const [before, setBefore] = useState('');
    const query = new URLSearchParams({ ...(filter && { [field]: filter }), ...(before && { before }) }).toString();
    return { filter, before, setBefore, change: (value: string) => { setFilter(value); setBefore(''); }, query: query ? '?' + query : '' };
}

function Filter({ value, change, options }: { value: string; change: (value: string) => void; options: readonly string[] }) {
    return <label>Status <select value={value} onChange={event => change(event.target.value)}>
        <option value="">All statuses</option>{options.map(item => <option key={item} value={item}>{enumLabel(item)}</option>)}
    </select></label>;
}

export function AdminPager({ next, previous, navigate }: { next?: string | null; previous: boolean; navigate: (cursor: string) => void }) {
    return <div className="staff-row">
        {previous && <button className="secondary" onClick={() => navigate('')}>First page</button>}
        {next && <button className="secondary" onClick={() => navigate(next)}>Next page</button>}
    </div>;
}

export function MerchantDirectory() {
    const filter = useFilter('status');
    const resource = useAdminData(adminPath + '/merchants' + filter.query, merchantPage);
    const [selected, setSelected] = useState<z.infer<typeof merchant>>();
    return <article>
        <h2>Merchant directory</h2>
        <Filter value={filter.filter} options={statuses} change={value => { setSelected(undefined); filter.change(value); }} />
        {resource.error && <p role="alert">{resource.error}</p>}
        {resource.error && <button className="secondary" onClick={() => { setSelected(undefined); resource.reload(); }}>Reload merchants</button>}
        {!resource.data && !resource.error && <p role="status">Loading merchants…</p>}
        {resource.data?.items.length === 0 && <p>No merchants match this filter.</p>}
        {resource.data?.items.map(row => <div className="staff-row" key={row._id}>
            <strong>{row.name}</strong><span>{row.status}</span><small>{row._id}</small>
            {(row.status === 'approved' || (row.status === 'suspended' && row.adminRevision > 0)) &&
                <button className="secondary" disabled={resource.busy} onClick={() => setSelected(row)}>
                    {row.status === 'approved' ? 'Suspend' : 'Reactivate'} {row.name}
                </button>}
        </div>)}
        {selected && <section aria-label="Confirm merchant status change" className="staff-row">
            <p>{selected.status === 'approved' ? 'Suspend' : 'Reactivate'} {selected.name}?</p>
            <button disabled={resource.busy} onClick={async () => {
                const action = selected.status === 'approved' ? 'suspend' : 'reactivate';
                if (await resource.mutate(adminPath + '/merchants/' + selected._id + '/status', 'POST', { action, revision: selected.adminRevision })) setSelected(undefined);
            }}>Confirm {selected.status === 'approved' ? 'suspension' : 'reactivation'}</button>
            <button className="secondary" disabled={resource.busy} onClick={() => setSelected(undefined)}>Cancel</button>
        </section>}
        <AdminPager next={resource.data?.next} previous={Boolean(filter.before)} navigate={cursor => { setSelected(undefined); filter.setBefore(cursor); }} />
    </article>;
}

export function ReturnOversight() {
    const filter = useFilter('state');
    const { data, error } = useAdminData(adminPath + '/returns' + filter.query, returnsPage);
    return <article><h2>Return oversight</h2><Filter value={filter.filter} change={filter.change} options={returnStates} />
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Loading returns…</p>}
        {data?.items.length === 0 && <p>No returns match this filter.</p>}
        {!!data?.items.length && <div className="table-wrap" tabIndex={0} role="region" aria-label="Return records"><table>
            <thead><tr><th scope="col">Seller order</th><th scope="col">Merchant</th><th scope="col">Status</th><th scope="col">Requested</th><th scope="col">Allocated</th></tr></thead>
            <tbody>{data.items.map(row => <tr key={row._id}><th scope="row">{row.orderId}</th><td>{row.merchantId}</td><td>{row.state}</td>
                <td>{displayPrice(row.requestedMinor, row.currency)}</td><td>{displayPrice(row.allocatedMinor, row.currency)}</td></tr>)}</tbody>
        </table></div>}
        <AdminPager next={data?.next} previous={Boolean(filter.before)} navigate={filter.setBefore} />
    </article>;
}

export function DisputeQueue() {
    const filter = useFilter('state');
    const path = adminPath + '/disputes';
    const { data, error, busy, mutate, reload } = useAdminData(path + filter.query, disputesPage);
    const [selected, setSelected] = useState<z.infer<typeof dispute>>();
    async function open(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        if (await mutate(path, 'POST', { orderId: String(fields.get('orderId')).trim(), kind: fields.get('kind') })) { filter.change(''); form.reset(); }
    }
    async function conclude(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!selected) return;
        const fields = new FormData(event.currentTarget);
        if (await mutate(path + '/' + selected._id + '/decision', 'POST', { action: 'resolve', outcome: fields.get('outcome'), revision: selected.revision })) setSelected(undefined);
    }
    return <article><h2>Disputes</h2>
        <form className="onboarding-fields" onSubmit={open}>
            <label>Seller order ID<input name="orderId" required pattern="[a-fA-F0-9]{24}" maxLength={24} /></label>
            <label>Issue type<select name="kind">{disputeKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
            <button disabled={busy}>Open dispute</button>
        </form>
        <Filter value={filter.filter} change={value => { setSelected(undefined); filter.change(value); }} options={disputeStates} />
        {error && <p role="alert">{error}</p>}
        {error && <button className="secondary" onClick={() => { setSelected(undefined); reload(); }}>Reload disputes</button>}
        {!data && !error && <p role="status">Loading disputes…</p>}
        {data?.items.length === 0 && <p>No disputes match this filter.</p>}
        {data?.items.map(row => <div key={row._id} className="staff-row">
            <strong>{row.orderId}</strong><span>{row.kind} · {enumLabel(row.state)}</span>
            {row.outcome && <span>{enumLabel(row.outcome)}</span>}
            {row.state === 'open' && <button className="secondary" disabled={busy} onClick={() => void mutate(path + '/' + row._id + '/decision', 'POST',
                { action: 'review', revision: row.revision })}>Start review</button>}
            {row.state === 'in-review' && <button className="secondary" disabled={busy} onClick={() => setSelected(row)}>Resolve dispute</button>}
        </div>)}
        {selected && <form className="onboarding-fields" onSubmit={conclude} aria-label="Resolve dispute">
            <p>Record a decision for {selected.orderId}.</p>
            <label>Outcome<select name="outcome">{disputeOutcomes.map(outcome => <option key={outcome} value={outcome}>{enumLabel(outcome)}</option>)}</select></label>
            <button disabled={busy}>Confirm resolution</button><button type="button" className="secondary" onClick={() => setSelected(undefined)}>Cancel</button>
        </form>}
        <AdminPager next={data?.next} previous={Boolean(filter.before)} navigate={cursor => { setSelected(undefined); filter.setBefore(cursor); }} />
    </article>;
}
