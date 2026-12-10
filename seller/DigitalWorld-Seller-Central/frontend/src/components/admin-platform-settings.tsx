'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { adminPage, adminPath, recordId, useAdminData } from '../lib/admin-api';
import { marketplace } from '../lib/catalog';
import { AdminPager } from './admin-merchant-operations';

const setting = z.object({ enabled: z.boolean(), revision: z.number().int() });
const settings = z.object({ registration: setting, categories: z.array(setting.extend({ marketplace, category: z.string() })) });
const overrides = z.record(z.string(), z.number().int().min(0).max(10_000));
const policies = adminPage(z.object({ _id: recordId, marketplace, version: z.string(), marketplaceBps: z.number(),
    categoryBps: overrides.default({}), merchantBps: overrides.default({}) }));

export function PlatformSettings() {
    const path = adminPath + '/settings';
    const { data, error, busy, mutate, reload } = useAdminData(path, settings);
    const [selectedMarket, selectMarket] = useState<z.infer<typeof marketplace>>('DIGITALWORLD');
    return <article><h2>Platform configuration</h2>
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Loading platform settings…</p>}
        {data && <>
            <h3>Merchant registration</h3><p>New merchant registration is {data.registration.enabled ? 'open' : 'paused'}.</p>
            <button className="secondary" disabled={busy} onClick={() => void mutate(path, 'PUT', {
                kind: 'registration', enabled: !data.registration.enabled, revision: data.registration.revision,
            })}>{data.registration.enabled ? 'Pause' : 'Resume'} registrations</button>
            <h3>Category availability</h3><p>These settings control new review submissions and publication. Published listings stay available.</p>
            <label>Marketplace <select value={selectedMarket} onChange={event => selectMarket(marketplace.parse(event.target.value))}>
                {marketplace.options.map(market => <option key={market}>{market}</option>)}
            </select></label>
            {data.categories.filter(row => row.marketplace === selectedMarket).map(row => <div className="staff-row" key={row.category}>
                <strong>{row.category}</strong><span>{row.enabled ? 'Open' : 'Paused'}</span>
                <button className="secondary" disabled={busy} onClick={() => void mutate(path, 'PUT', {
                    kind: 'category', marketplace: row.marketplace, category: row.category, enabled: !row.enabled, revision: row.revision,
                })}>{row.enabled ? 'Pause' : 'Resume'} {row.category}</button>
            </div>)}
        </>}
        {error && <button className="secondary" onClick={reload}>Reload settings</button>}
    </article>;
}

export function CommissionPolicies() {
    const path = '/admin/settlements/policies';
    const [before, setBefore] = useState('');
    const [validation, setValidation] = useState('');
    const { data, error, busy, mutate, reload } = useAdminData(path + (before ? '?' + new URLSearchParams({ before }) : ''), policies);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setValidation('');
        const form = event.currentTarget;
        const fields = new FormData(form);
        let categoryBps: z.infer<typeof overrides>;
        let merchantBps: z.infer<typeof overrides>;
        try {
            categoryBps = overrides.parse(JSON.parse(String(fields.get('categoryBps')).trim() || '{}'));
            merchantBps = overrides.parse(JSON.parse(String(fields.get('merchantBps')).trim() || '{}'));
        } catch { setValidation('Enter each override as a JSON object with integer basis-point values from 0 to 10,000.'); return; }
        if (await mutate(path, 'POST', { marketplace: fields.get('marketplace'), version: fields.get('version'),
            marketplaceBps: Number(fields.get('marketplaceBps')), categoryBps, merchantBps })) { setBefore(''); form.reset(); }
    }
    return <article><h2>Commission policies</h2>
        <p>Publish a new version when rates change. Settlement posting selects a policy explicitly.</p>
        {validation && <p role="alert">{validation}</p>}
        {error && <p role="alert">{error}</p>}
        <form className="onboarding-fields" onSubmit={submit}>
            <label>Marketplace<select name="marketplace">{marketplace.options.map(market => <option key={market}>{market}</option>)}</select></label>
            <label>Policy version<input name="version" maxLength={64} required /></label>
            <label>Marketplace commission (basis points)<input type="number" name="marketplaceBps" min={0} max={10000} step={1} required /></label>
            <details><summary>Commission overrides</summary>
                <label>Category rates JSON<textarea name="categoryBps" maxLength={8192} /></label>
                <label>Merchant rates JSON<textarea name="merchantBps" maxLength={8192} /></label>
            </details>
            <button disabled={busy}>Publish policy version</button>
        </form>
        {!data && !error && <p role="status">Loading policies…</p>}
        {data?.items.length === 0 && <p>No commission policies have been published.</p>}
        {data?.items.map(row => <div className="staff-row" key={row._id}>
            <strong>{row.marketplace} · {row.version}</strong><span>{row.marketplaceBps / 100}% marketplace rate</span>
            <details><summary>View overrides</summary><dl>
                {Object.entries(row.categoryBps).map(([key, rate]) => <div key={key}><dt>{key}</dt><dd>{rate / 100}%</dd></div>)}
                {Object.entries(row.merchantBps).map(([key, rate]) => <div key={key}><dt>{key}</dt><dd>{rate / 100}%</dd></div>)}
                {!Object.keys(row.categoryBps).length && !Object.keys(row.merchantBps).length && <div><dt>Overrides</dt><dd>None</dd></div>}
            </dl></details>
        </div>)}
        {error && <button className="secondary" onClick={reload}>Reload policies</button>}
        <AdminPager next={data?.next} previous={Boolean(before)} navigate={setBefore} />
    </article>;
}
