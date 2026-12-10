'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { sellerRequest } from '../lib/seller-api';

const rosterSchema = z.object({
    members: z.array(z.object({ id: z.string(), role: z.string(), name: z.string(), email: z.string() })),
    invitations: z.array(z.object({ _id: z.string(), role: z.string(), email: z.string(), expiresAt: z.string() })),
});

export default function StoreStaff({ merchantPath }: { merchantPath: string }) {
    const path = merchantPath + '/staff';
    const [roster, setRoster] = useState<z.infer<typeof rosterSchema>>();
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();
    const [working, setWorking] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        sellerRequest(path, 'GET', undefined, controller.signal)
            .then(value => setRoster(rosterSchema.parse(value)))
            .catch(error => {
                if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
            });
        return () => controller.abort();
    }, [path]);

    async function submit(endpoint: string, method: string, data: object, success: string) {
        setWorking(true);
        setMessage(undefined);
        try {
            await sellerRequest(path + endpoint, method, data);
            setRoster(rosterSchema.parse(await sellerRequest(path)));
            setMessage({ text: success });
        } catch (error) {
            setMessage({ error: true, text: error instanceof Error ? error.message : 'The staff change could not be saved.' });
        } finally {
            setWorking(false);
        }
    }

    function invite(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        void submit('/invitations', 'POST', Object.fromEntries(new FormData(event.currentTarget)), 'Invitation request accepted.');
    }

    return <article className="onboarding-panel">
        <h3>Staff access</h3>
        {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
        <form className="onboarding-fields" onSubmit={invite}>
            <label>Staff email<input name="email" type="email" required maxLength={254} /></label>
            <label>Permissions<select name="role"><option value="staff">Staff</option><option value="manager">Manager</option></select></label>
            <button className="secondary" disabled={working}>Invite staff member</button>
        </form>
        {roster?.members.map(person => <div className="staff-row" key={person.id}>
            <span>{person.name} <small>{person.email}</small></span>
            {person.role === 'owner' ? <strong>Owner</strong> : <>
                <select aria-label={'Permissions for ' + person.name} value={person.role} disabled={working}
                    onChange={event => void submit('/members/' + person.id, 'PATCH', { role: event.target.value }, 'Permissions updated.')}>
                    <option value="staff">Staff</option><option value="manager">Manager</option>
                </select>
                <button className="secondary" disabled={working} onClick={() => {
                    if (window.confirm('Remove this member’s access to the store?')) void submit('/members/' + person.id, 'DELETE', {}, 'Access removed.');
                }}>Remove</button>
            </>}
        </div>)}
        {roster?.invitations.map(invitation => <div className="staff-row" key={invitation._id}>
            <span>{invitation.email} <small>{invitation.role} · Pending</small></span>
            <button className="secondary" disabled={working} onClick={() => void submit('/invitations/' + invitation._id, 'DELETE', {}, 'Invitation revoked.')}>Revoke</button>
        </div>)}
    </article>;
}
