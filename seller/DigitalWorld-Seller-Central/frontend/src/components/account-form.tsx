'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { postAccount, postGoogleAccount } from '../lib/account-api';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import type { AccountAction as Action } from '../lib/navigation';


const titles: Record<Action, string> = {
    login: 'Sign in', register: 'Create a merchant account', 'forgot-password': 'Forgot password',
    'resend-verification': 'Resend verification email', verify: 'Verify your email', reset: 'Choose a new password',
};

const successes: Partial<Record<Action, string>> = {
    register: 'If the address can be registered, a verification link will arrive by email.',
    'forgot-password': 'If the address is registered and verified, a password reset link will arrive by email.',
    'resend-verification': 'If the account still needs verification, a new link will arrive by email.',
    verify: 'Your email is verified. You can now sign in.',
    reset: 'Your password was updated and prior sessions were revoked. Sign in with your new password.',
};

const firebaseConfig = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

function firebaseAuth() {
    if (Object.values(firebaseConfig).some(value => !value)) throw new Error('Google sign-in is not configured.');
    const app = getApps().find(value => value.name === 'seller-central-auth') ?? initializeApp(firebaseConfig, 'seller-central-auth');
    return getAuth(app);
}

export function AccountForm({ action }: { action: Action }) {
    const [token, setToken] = useState('');
    const [feedback, setFeedback] = useState<{ ok: boolean; message: string }>();
    const [pending, setPending] = useState(false);
    const [googlePending, setGooglePending] = useState(false);
    const needsToken = action === 'verify' || action === 'reset';
    const newPassword = action === 'register' || action === 'reset';

    useEffect(() => {
        if (!needsToken) return;
        const value = new URLSearchParams(window.location.hash.slice(1)).get('token');
        if (value && /^[A-Za-z0-9_-]{43}$/.test(value)) setToken(value);
        window.history.replaceState(window.history.state, '', window.location.pathname);
    }, [needsToken]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (newPassword && fields.get('password') !== fields.get('confirmPassword')) {
            setFeedback({ ok: false, message: 'The passwords must match.' });
            return;
        }
        fields.delete('confirmPassword');
        const body: Record<string, FormDataEntryValue | boolean> = Object.fromEntries(fields);
        if (needsToken) body.token = token;
        if (action === 'login') body.remember = fields.has('remember');
        setFeedback(undefined);
        setPending(true);
        const result = await postAccount(action, body);
        setPending(false);
        if (!result.ok) {
            setFeedback(result);
            return;
        }
        if (action === 'login') {
            window.location.assign('/dashboard');
            return;
        }
        setFeedback({ ok: true, message: successes[action] ?? '' });
    }

    async function googleSignIn() {
        setFeedback(undefined);
        setGooglePending(true);
        try {
            const merchantName = action === 'register'
                ? document.querySelector<HTMLInputElement>('input[name="merchantName"]')?.value.trim()
                : undefined;
            if (action === 'register' && !merchantName) {
                setFeedback({ ok: false, message: 'Enter your business name before continuing with Google.' });
                setGooglePending(false);
                return;
            }
            const auth = firebaseAuth();
            const { user } = await signInWithPopup(auth, new GoogleAuthProvider());
            try {
                const idToken = await user.getIdToken();
                const result = await postGoogleAccount(idToken, merchantName || user.displayName || 'My business');
                if (!result.ok) {
                    setFeedback(result);
                    return;
                }
            } finally {
                // Seller Central uses its own server session after the token exchange.
                await signOut(auth).catch(() => undefined);
            }
            window.location.assign('/dashboard');
        } catch (error) {
            const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
            const message = code === 'auth/popup-blocked'
                ? 'Your browser blocked the Google sign-in window. Allow pop-ups for Seller Central and try again.'
                : code === 'auth/popup-closed-by-user'
                    ? 'The Google sign-in window closed before sign-in completed. Please try again.'
                    : error instanceof Error ? error.message : 'Google sign-in failed. Please try again.';
            setFeedback({ ok: false, message });
        } finally {
            setGooglePending(false);
        }
    }

    return <article className="auth-panel">
        <p className="eyebrow">DIGITALWORLD SELLER CENTRAL</p>
        <h1>{titles[action]}</h1>
        {needsToken && !token && !feedback && <p>Open the link in your account email to continue.</p>}
        {feedback && <p role={feedback.ok ? 'status' : 'alert'} className={feedback.ok ? 'auth-success' : 'auth-error'}>{feedback.message}</p>}
        {(action === 'login' || action === 'register') && !feedback?.ok && <button type="button" className="auth-google" disabled={pending || googlePending} onClick={() => void googleSignIn()}>
            <span className="auth-google-mark" aria-hidden="true">G</span>
            <span>{googlePending ? 'Connecting to Google…' : 'Continue with Google'}</span>
        </button>}
        {(action === 'login' || action === 'register') && !feedback?.ok && <div className="auth-divider" aria-hidden="true"><span>or</span></div>}
        {!feedback?.ok && <form className="auth-form" onSubmit={submit}>
            {action === 'register' && <>
                <label>Full name<input name="name" autoComplete="name" maxLength={100} required /></label>
                <label>Business name<input name="merchantName" autoComplete="organization" maxLength={100} required /></label>
            </>}
            {!needsToken && <label>Email<input type="email" name="email" autoComplete="username" maxLength={254} required /></label>}
            {(newPassword || action === 'login') && <label>Password<input name="password" type="password" autoComplete={newPassword ? 'new-password' : 'current-password'} minLength={newPassword ? 15 : undefined} maxLength={128} required /></label>}
            {newPassword && <>
                <small>Use at least 15 characters.</small>
                <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={15} maxLength={128} required /></label>
            </>}
            {action === 'login' && <label className="auth-checkbox"><input name="remember" type="checkbox" /> Remember this device</label>}
            <button className="auth-primary" disabled={pending || googlePending || (needsToken && !token)}>{pending ? 'Please wait…' : titles[action]}</button>
        </form>}
        <nav aria-label="Account help" className="auth-links">
            {action === 'login' ? <>
                <Link href="/auth/register">Start selling</Link>
                <Link href="/auth/forgot-password">Forgot password?</Link>
                <Link href="/auth/resend-verification">Resend verification email</Link>
            </> : <Link href="/auth/login">Back to sign in</Link>}
        </nav>
    </article>;
}
