'use client';

import { useState } from 'react';
import { z } from 'zod';
import { adminPage, adminPath, enumLabel, recordId, timestamp, useAdminData } from '../lib/admin-api';
import { AdminPager } from './admin-merchant-operations';

const health = z.object({ databaseConnected: z.boolean(), services: z.array(z.object({ name: z.string(), ready: z.boolean() })), checkedAt: timestamp });
const analytics = z.object({ merchants: z.object({ onboarding: z.number(), approved: z.number(), suspended: z.number() }),
    orders: z.number().nullable(), returns: z.number().nullable(), openDisputes: z.number(), checkedAt: timestamp });
const audit = adminPage(z.object({ _id: recordId, event: z.string(), userId: recordId.optional(), requestId: z.string(),
    subject: z.string().optional(), decision: z.string().optional(), createdAt: timestamp }));
const security = z.object({ deniedLogins: z.number(), since: timestamp,
    recent: z.array(z.object({ _id: recordId, createdAt: timestamp, requestId: z.string() })) });

function time(value: string) { return <time dateTime={value}>{new Date(value).toLocaleString()}</time>; }

export function PlatformOverview() {
    const availability = useAdminData(adminPath + '/health', health);
    const counts = useAdminData(adminPath + '/analytics', analytics);
    return <>
        <article><h2>System health</h2>
            <button className="secondary" onClick={() => { availability.reload(); counts.reload(); }}>Refresh platform overview</button>
            {availability.error && <p role="alert">{availability.error}</p>}
            {!availability.data && !availability.error && <p role="status">Checking system health…</p>}
            {availability.data && <><p>Checked {time(availability.data.checkedAt)}</p><dl>
                <div className="status-row"><dt>Database</dt><dd>{availability.data.databaseConnected ? 'Connected' : 'Disconnected'}</dd></div>
                {availability.data.services.map(service => <div key={service.name} className="status-row"><dt>{service.name}</dt><dd>{service.ready ? 'Ready' : 'Unavailable'}</dd></div>)}
            </dl></>}
        </article>
        <article><h2>Platform activity</h2>
            {counts.error && <p role="alert">{counts.error}</p>}
            {!counts.data && !counts.error && <p role="status">Loading platform activity…</p>}
            {counts.data && <><p>As of {time(counts.data.checkedAt)}</p><dl>
                {Object.entries(counts.data.merchants).map(([status, count]) => <div key={status} className="status-row"><dt>{enumLabel(status)} merchants</dt><dd>{count}</dd></div>)}
                <div className="status-row"><dt>Seller orders</dt><dd>{counts.data.orders ?? 'Unavailable'}</dd></div>
                <div className="status-row"><dt>Return cases</dt><dd>{counts.data.returns ?? 'Unavailable'}</dd></div>
                <div className="status-row"><dt>Unresolved disputes</dt><dd>{counts.data.openDisputes}</dd></div>
            </dl></>}
        </article>
    </>;
}

export function PlatformAudit() {
    const [before, setBefore] = useState('');
    const trail = useAdminData(adminPath + '/audit' + (before ? '?' + new URLSearchParams({ before }) : ''), audit);
    const access = useAdminData(adminPath + '/security', security);
    return <>
        <article><h2>Administrative audit trail</h2>
            {trail.error && <p role="alert">{trail.error}</p>}
            {!trail.data && !trail.error && <p role="status">Loading administrative records…</p>}
            {trail.data?.items.length === 0 && <p>No administrative actions in the retention window.</p>}
            {!!trail.data?.items.length && <div className="table-wrap" role="region" aria-label="Administrative actions" tabIndex={0}><table>
                <thead><tr><th scope="col">Action</th><th scope="col">Time</th><th scope="col">Administrator</th><th scope="col">Record</th><th scope="col">Decision</th><th scope="col">Request</th></tr></thead>
                <tbody>{trail.data.items.map(row => <tr key={row._id}><th scope="row">{enumLabel(row.event)}</th>
                    <td>{time(row.createdAt)}</td><td>{row.userId ?? 'Unavailable'}</td><td>{row.subject ?? '—'}</td><td>{row.decision ?? '—'}</td><td>{row.requestId}</td>
                </tr>)}</tbody>
            </table></div>}
            <AdminPager next={trail.data?.next} previous={Boolean(before)} navigate={setBefore} />
            <button className="secondary" onClick={() => { trail.reload(); access.reload(); }}>Refresh activity</button>
        </article>
        <article><h2>Security activity</h2>
            {access.error && <p role="alert">{access.error}</p>}
            {!access.data && !access.error && <p role="status">Loading sign-in activity…</p>}
            {access.data && <><p>{access.data.deniedLogins} denied sign-ins since {time(access.data.since)}.</p>
                {!!access.data.recent.length && <ul>{access.data.recent.map(row => <li key={row._id}>{time(row.createdAt)} · {row.requestId}</li>)}</ul>}
            </>}
        </article>
    </>;
}
