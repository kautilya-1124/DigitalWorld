'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { postAccount } from '../lib/account-api';

export default function AccountProfile({ name, email }: { name: string; email: string }) {
    const router = useRouter();
    const [message, setMessage] = useState<{ ok: boolean; text: string }>();
    const [busy, setBusy] = useState(false);
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        setBusy(true);
        const result = await postAccount('profile', { name: values.get('name') });
        setBusy(false);
        setMessage({ ok: result.ok, text: result.ok ? 'Profile saved.' : result.message });
        if (result.ok) router.refresh();
    }
    return <article className="onboarding-panel">
        <h3>Account profile</h3>
        <p>{email}</p>
        {message && <p role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
        <form className="onboarding-fields" onSubmit={save}>
            <label>Display name<input required name="name" defaultValue={name} minLength={2} maxLength={100} /></label>
            <button className="secondary" disabled={busy}>Save profile</button>
        </form>
    </article>;
}
