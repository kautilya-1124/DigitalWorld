'use client';

import { useEffect, useState } from 'react';
import { z } from 'zod';
import { displayExactPrice, displayPrice, optionsSchema } from '../lib/catalog';
import { sellerRequest } from '../lib/seller-api';
import PromotionForm from './promotion-form';

const campaign = z.object({
    _id: z.string(), name: z.string(), kind: z.enum(['percentage', 'fixed']), value: z.number(), currency: z.string(), marketplace: z.string(),
    code: z.string().optional(), productSku: z.string().optional(), category: z.string().optional(), minimumMinor: z.number(),
    enabled: z.boolean(), status: z.enum(['disabled', 'scheduled', 'active', 'expired', 'exhausted']),
    startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), uses: z.number(), redemptionLimit: z.number().optional(),
    discountedMinor: z.string().regex(/^\d+$/),
});
const campaignPage = z.object({ items: z.array(campaign), next: z.string().nullable() });
type Merchant = { id: string; name: string; status: string; role: string };

function Campaigns({ merchant }: { merchant: Merchant }) {
    const [page, setPage] = useState<z.infer<typeof campaignPage>>();
    const [options, setOptions] = useState<z.infer<typeof optionsSchema>>();
    const [optionsError, setOptionsError] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);
    const canWrite = merchant.status === 'approved' && ['owner', 'manager'].includes(merchant.role);
    const merchantPath = '/merchants/' + encodeURIComponent(merchant.id);
    const path = merchantPath + '/promotions';

    useEffect(() => {
        const controller = new AbortController();
        void sellerRequest(path, 'GET', undefined, controller.signal).then(value => setPage(campaignPage.parse(value))).catch(failure => {
            if (!controller.signal.aborted) setError(failure.message);
        });
        if (canWrite) void sellerRequest('/catalog/options', 'GET', undefined, controller.signal)
            .then(value => setOptions(optionsSchema.parse(value))).catch(failure => {
                if (!controller.signal.aborted) setOptionsError(failure.message);
            });
        return () => controller.abort();
    }, [canWrite, path]);

    async function refresh(before?: string) {
        setBusy(true);
        setError('');
        try {
            const result = campaignPage.parse(await sellerRequest(path + (before ? '?' + new URLSearchParams({ before }) : '')));
            setPage(previous => before && previous ? { ...result, items: [...previous.items, ...result.items] } : result);
        } catch (failure) { setError(failure instanceof Error ? failure.message : 'Campaigns are unavailable.'); }
        finally { setBusy(false); }
    }

    async function create(input: object) {
        await sellerRequest(path, 'POST', input);
        setNotice('Campaign created. Enable it when you are ready.');
        await refresh();
    }

    async function setEnabled(item: z.infer<typeof campaign>, enabled: boolean) {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await sellerRequest(path + '/' + item._id, 'PATCH', { enabled });
            setNotice(enabled ? 'Campaign enabled.' : 'Campaign disabled.');
            await refresh();
        } catch (failure) { setError(failure instanceof Error ? failure.message : 'Campaign status could not be updated.'); }
        finally { setBusy(false); }
    }

    return <article>
        <h2>Discount campaigns</h2>
        <p>One offer applies per merchant and currency at checkout. A valid coupon takes priority over automatic discounts.</p>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {!page && !error && <p role="status">Loading campaigns…</p>}
        {page?.items.length === 0 && <p>No campaigns yet.</p>}
        {page && page.items.length > 0 && <>
            <p>Redemptions and discounts include all placed orders, including orders later cancelled or refunded.</p>
            <div className="table-wrap" role="region" aria-label="Discount campaigns" tabIndex={0}><table>
                <thead><tr><th scope="col">Campaign</th><th scope="col">Offer</th><th scope="col">Schedule</th><th scope="col">Redemptions</th>
                    {canWrite && <th scope="col">Action</th>}</tr></thead>
                <tbody>{page.items.map(item => <tr key={item._id}>
                    <th scope="row">{item.name}<br /><small>{item.marketplace} · {item.currency}</small></th>
                    <td>{item.kind === 'percentage' ? item.value / 100 + '%' : displayPrice(item.value, item.currency)} · {item.code ?? 'Automatic'}
                        <br /><small>{item.productSku ?? item.category ?? 'All products'}</small>
                        {item.minimumMinor > 0 && <><br /><small>Minimum {displayPrice(item.minimumMinor, item.currency)}</small></>}</td>
                    <td>{item.status}<br /><small><time dateTime={item.startsAt}>{new Date(item.startsAt).toLocaleString()}</time>
                        {' – '}<time dateTime={item.endsAt}>{new Date(item.endsAt).toLocaleString()}</time></small></td>
                    <td>{item.uses}{item.redemptionLimit !== undefined && ' / ' + item.redemptionLimit}<br />{displayExactPrice(item.discountedMinor, item.currency)} discounted</td>
                    {canWrite && <td>{item.status !== 'expired' && (item.status !== 'exhausted' || item.enabled) && <button className="secondary"
                        aria-label={(item.enabled ? 'Disable ' : 'Enable ') + item.name} disabled={busy}
                        onClick={() => void setEnabled(item, !item.enabled)}>{item.enabled ? 'Disable' : 'Enable'}</button>}</td>}
                </tr>)}</tbody>
            </table></div>
        </>}
        <div className="staff-row">
            <button className="secondary" disabled={busy} onClick={() => void refresh()}>Refresh campaigns</button>
            {page?.next && <button className="secondary" disabled={busy} onClick={() => void refresh(page.next ?? undefined)}>Load more campaigns</button>}
        </div>
        {optionsError && <p role="alert">{optionsError}</p>}
        {canWrite && options && <PromotionForm options={options} productPath={merchantPath + '/products'} onCreate={create} />}
        {!canWrite && <p>Owners and managers of approved merchant accounts can create and enable campaigns.</p>}
    </article>;
}

export default function MerchantPromotions({ merchants }: { merchants: Merchant[] }) {
    const [selected, setSelected] = useState(merchants[0]?.id ?? '');
    const merchant = merchants.find(item => item.id === selected) ?? merchants[0];
    if (!merchant) return <article><p>Promotions require a merchant workspace.</p></article>;
    return <>
        {merchants.length > 1 && <label>Merchant workspace<select value={merchant.id} onChange={event => setSelected(event.target.value)}>
            {merchants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        <Campaigns key={merchant.id} merchant={merchant} />
    </>;
}
