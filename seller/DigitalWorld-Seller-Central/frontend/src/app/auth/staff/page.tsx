'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { sellerRequest } from '../../../lib/seller-api';

export default function AcceptInvitation() {
    const [token, setToken] = useState('');
    const [message, setMessage] = useState('');
    const [accepted, setAccepted] = useState(false);
    const [pending, setPending] = useState(false);

    useEffect(() => {
        const value = new URLSearchParams(window.location.hash.slice(1)).get('token');
        if (value && /^[A-Za-z0-9_-]{43}$/.test(value)) setToken(value);
        window.history.replaceState(window.history.state, '', window.location.pathname);
    }, []);

    async function accept() {
        setPending(true);
        setMessage('');
        try {
            await sellerRequest('/staff/accept', 'POST', { token });
            setAccepted(true);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'The invitation could not be accepted.');
        } finally {
            setPending(false);
        }
    }

    return <article className="auth-panel">
        <h1>Seller Central invitation</h1>
        {accepted ? <p role="status">Invitation accepted. <Link href="/dashboard/store">Open your workspaces</Link></p> : <>
            <p>Sign in with the email address that received the invitation, then open the link from your email.</p>
            {message && <p role="alert">{message}</p>}
            <button className="auth-primary" disabled={!token || pending} onClick={() => void accept()}>Accept invitation</button>
            <nav className="auth-links"><Link href="/auth/login">Sign in</Link><Link href="/auth/register">Create account</Link></nav>
        </>}
    </article>;
}
