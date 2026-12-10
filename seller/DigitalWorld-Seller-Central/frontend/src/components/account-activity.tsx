'use client';

import { useEffect, useState } from 'react';
import { z } from 'zod';
import { postAccount } from '../lib/account-api';

const pageSchema = z.object({
    items: z.array(z.object({ id: z.string(), event: z.string(), createdAt: z.iso.datetime() })),
    next: z.string().nullable(),
});
type ActivityPage = z.infer<typeof pageSchema>;

const descriptions: Record<string, string> = {
    registered: 'Account created', email_verified: 'Email verified', login: 'Signed in',
    login_denied: 'Unsuccessful sign-in', logout: 'Signed out', session_rotated: 'Session refreshed',
    password_reset: 'Password reset', sessions_revoked: 'All sessions revoked',
    kyc_review_accessed: 'Reviewed merchant application', kyc_document_accessed: 'Downloaded merchant evidence',
    administrator_granted: 'Administrator access granted',
};

export default function AccountActivity() {
    const [history, setHistory] = useState<ActivityPage>();
    const [pending, setPending] = useState(true);
    const [error, setError] = useState('');
    const [confirming, setConfirming] = useState(false);
    const [revoking, setRevoking] = useState(false);

    async function load(before?: string, signal?: AbortSignal) {
        setPending(true);
        setError('');
        try {
            const path = '/seller-api/v1/auth/activity' + (before ? '?' + new URLSearchParams({ before }) : '');
            const response = await fetch(path, { cache: 'no-store', signal });
            if (!response.ok) throw new Error();
            const page = pageSchema.parse(await response.json());
            setHistory(previous => ({ ...page, items: before ? [...(previous?.items ?? []), ...page.items] : page.items }));
        } catch {
            if (!signal?.aborted) setError('Account activity is unavailable. Please try again.');
        } finally {
            if (!signal?.aborted) setPending(false);
        }
    }

    useEffect(() => {
        const controller = new AbortController();
        void load(undefined, controller.signal);
        return () => controller.abort();
    }, []);

    async function revoke() {
        setRevoking(true);
        const result = await postAccount('sessions/revoke-all', {});
        setRevoking(false);
        if (result.ok) window.location.assign('/auth/login');
        else setError(result.message);
    }

    return <article className="account-activity">
        <h3>Account activity</h3>
        {pending && <p role="status">Loading activity…</p>}
        {error && <p role="alert">{error} <button className="secondary" onClick={() => void load()}>Retry activity</button></p>}
        {history && <ul>{history.items.map(item => <li key={item.id}>
            {descriptions[item.event] ?? 'Account update'} <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
        </li>)}</ul>}
        {history?.items.length === 0 && <p>No account activity.</p>}
        {history?.next && <button className="secondary" disabled={pending} onClick={() => void load(history.next ?? undefined)}>Load more</button>}
        {confirming ? <div role="group" aria-label="Confirm session revocation">
            <p>This signs you out on every device, including this one.</p>
            <button className="secondary" disabled={revoking} onClick={() => void revoke()}>Confirm sign out everywhere</button>
            <button className="secondary" disabled={revoking} onClick={() => setConfirming(false)}>Cancel</button>
        </div> : <button className="secondary" onClick={() => setConfirming(true)}>Sign out everywhere</button>}
    </article>;
}
