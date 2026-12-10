type AccountReply = { ok: true } | { ok: false; message: string };

export async function postGoogleAccount(idToken: string, merchantName: string): Promise<AccountReply> {
    try {
        const response = await fetch('/seller-api/v1/auth/google', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
            body: JSON.stringify({ idToken, merchantName }), signal: AbortSignal.timeout(15_000),
        });
        if (response.ok) {
            const session = await fetch('/seller-api/v1/auth/session', {
                credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10_000),
            });
            if (session.ok) return { ok: true };
            return { ok: false, message: 'Google authenticated, but the seller session was not saved. Check browser cookie settings and try again.' };
        }
        const data: unknown = await response.json().catch(() => undefined);
        const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
            ? data.error : 'Google sign-in is unavailable. Try again.';
        return { ok: false, message };
    } catch {
        return { ok: false, message: 'The account service is unavailable. Try again.' };
    }
}

export async function postAccount(action: string, body: object): Promise<AccountReply> {
    try {
        const response = await fetch('/seller-api/v1/auth/' + action, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15_000),
        });
        if (response.ok) return { ok: true };
        const data: unknown = await response.json().catch(() => undefined);
        const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
            ? data.error : 'The account service is unavailable. Try again.';
        return { ok: false, message };
    } catch {
        return { ok: false, message: 'The account service is unavailable. Try again.' };
    }
}
