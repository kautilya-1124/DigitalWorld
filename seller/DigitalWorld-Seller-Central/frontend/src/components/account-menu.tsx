'use client';

import { useState } from 'react';
import { postAccount } from '../lib/account-api';

export default function AccountMenu({ name, email }: { name: string; email: string }) {
    const [open, setOpen] = useState(false);
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    async function logout() {
        setPending(true);
        const result = await postAccount('logout', {});
        setPending(false);
        if (result.ok) window.location.assign('/auth/login');
        else setError(result.message);
    }
    return <div className="notification" onKeyDown={event => {
        if (event.key === 'Escape' && open) {
            setOpen(false);
            event.currentTarget.querySelector('button')?.focus();
        }
    }}>
        <button className="avatar account-toggle" aria-expanded={open} aria-label="Merchant account" onClick={() => setOpen(value => !value)}>
            {name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}
        </button>
        {open && <div className="dropdown notice"><b>{name}</b><p>{email}</p>
            {error && <p role="alert">{error}</p>}
            <button disabled={pending} onClick={() => void logout()}>{pending ? 'Signing out…' : 'Sign out'}</button>
        </div>}
    </div>;
}
