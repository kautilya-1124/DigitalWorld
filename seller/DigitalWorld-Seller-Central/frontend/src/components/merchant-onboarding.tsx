'use client';

import { useEffect, useState } from 'react';
import { z } from 'zod';
import { applicationSchema, merchantOnboarding, type Application } from '../lib/onboarding-api';
import { fileBase64, sellerRequest as onboardingRequest } from '../lib/seller-api';

const steps = ['Business', 'Addresses', 'Payout details', 'Documents and terms'];
const addressFields = [['line', 'Street address'], ['city', 'City'], ['state', 'State or union territory'], ['postalCode', 'PIN code']] as const;
const documentOptions = [['tax', 'Tax document'], ['bank', 'Bank account evidence'], ['business', 'Business registration evidence']] as const;
const revisionSchema = z.object({ revision: z.number().int(), documentKinds: z.array(z.string()).optional() });

function MerchantApplication({ merchantId }: { merchantId: string }) {
    const [application, setApplication] = useState<Application>();
    const [step, setStep] = useState(0);
    const [busy, setBusy] = useState(false);
    const [accepted, setAccepted] = useState(false);
    const [message, setMessage] = useState<{ error?: boolean; text: string }>();
    const path = merchantOnboarding(merchantId);

    useEffect(() => {
        const controller = new AbortController();
        onboardingRequest(path, 'GET', undefined, controller.signal)
            .then(value => setApplication(applicationSchema.parse(value)))
            .catch(error => {
                if (!controller.signal.aborted) setMessage({ error: true, text: error.message });
            });
        return () => controller.abort();
    }, [path]);

    if (!application) return <article aria-busy={!message}>
        {message ? <p role="alert">{message.text}</p> : <p role="status">Loading your application…</p>}
    </article>;

    const { draft } = application;
    const editable = application.status === 'draft' || application.status === 'rejected';
    const update = (key: string, value: unknown) => setApplication({ ...application, draft: { ...draft, [key]: value } });
    const input = (key: string, label: string, maximum = 160) => <label key={key}>{label}
        <input disabled={busy} value={String(draft[key] ?? '')} maxLength={maximum} onChange={event => update(key, event.target.value)} />
    </label>;

    function address(key: string, label: string) {
        const data = z.record(z.string(), z.string()).catch({}).parse(draft[key]);
        return <fieldset key={key}><legend>{label}</legend>
            {addressFields.map(([name, title]) => <label key={name}>{title}
                <input disabled={busy} value={data[name] ?? ''} maxLength={name === 'postalCode' ? 6 : 160}
                    onChange={event => update(key, { ...data, [name]: event.target.value })} />
            </label>)}
        </fieldset>;
    }

    async function save() {
        const snapshot = {
            ...draft,
            gstin: typeof draft.gstin === 'string' && draft.gstin.trim() ? draft.gstin : null,
            warehouseAddress: draft.warehouseAddress ?? null,
            gstApplies: draft.gstApplies === true,
        };
        return revisionSchema.parse(await onboardingRequest(path, 'PUT', { revision: application!.revision, draft: snapshot })).revision;
    }

    async function run(action: () => Promise<void>, success: string) {
        setBusy(true);
        setMessage(undefined);
        try {
            await action();
            setMessage({ text: success });
        } catch (error) {
            setMessage({ error: true, text: error instanceof Error ? error.message : 'Unable to save changes.' });
        } finally {
            setBusy(false);
        }
    }

    async function upload(kind: string, file?: File) {
        if (!file || busy) return;
        if (file.size > 512 * 1024) {
            setMessage({ error: true, text: 'Choose a PDF, JPEG, or PNG up to 512 KiB.' });
            return;
        }
        await run(async () => {
            const currentRevision = application!.revision || await save();
            setApplication(previous => previous && { ...previous, revision: currentRevision });
            const data = revisionSchema.parse(await onboardingRequest(path + '/documents', 'POST', {
                revision: currentRevision, kind, contents: await fileBase64(file), mime: file.type,
            }));
            setApplication(previous => previous && { ...previous, revision: data.revision, documentKinds: data.documentKinds ?? [] });
        }, 'Document saved.');
    }

    return <article className="onboarding-panel">
        <h3>Verification status</h3>
        <p className="kyc-state">{application.status}</p>
        {application.history.length > 0 && <ul>{application.history.map((entry, index) => <li key={entry.at + index}>
            {entry.status} · <time dateTime={entry.at}>{new Date(entry.at).toLocaleDateString()}</time>{entry.reason && <p>{entry.reason}</p>}
        </li>)}</ul>}
        {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
        {application.status === 'submitted' && <p>Your application is awaiting a manual review.</p>}
        {application.status === 'approved' && <p>An administrator approved your application.</p>}
        {editable && <>
            <nav aria-label="Onboarding steps" className="onboarding-steps">
                {steps.map((name, index) => <button key={name} className="secondary" type="button" aria-current={step === index ? 'step' : undefined}
                    disabled={busy} onClick={() => setStep(index)}>{name}</button>)}
            </nav>
            <div className="onboarding-fields">
                {step === 0 && <>
                    <label>Merchant type<select disabled={busy} value={String(draft.merchantType ?? '')} onChange={event => update('merchantType', event.target.value || undefined)}>
                        <option value="">Select merchant type</option><option value="individual">Individual seller</option>
                        <option value="proprietorship">Proprietorship</option><option value="partnership">Partnership</option><option value="company">Registered company</option>
                    </select></label>
                    {input('contactName', 'Contact name')}{input('contactPhone', 'Contact phone', 20)}{input('legalName', 'Legal business name')}
                    {input('storeName', 'Proposed store name')}{input('pan', 'PAN', 10)}{input('gstin', 'GSTIN if applicable', 15)}
                    <label><input type="checkbox" disabled={busy} checked={draft.gstApplies === true} onChange={event => update('gstApplies', event.target.checked)} />
                        GST registration applies to my business</label>
                </>}
                {step === 1 && <>
                    {address('businessAddress', 'Business address')}{address('pickupAddress', 'Pickup address')}
                    <label><input type="checkbox" disabled={busy} checked={draft.warehouseAddress != null}
                        onChange={event => update('warehouseAddress', event.target.checked ? {} : null)} /> Add a warehouse address</label>
                    {draft.warehouseAddress != null && address('warehouseAddress', 'Warehouse address')}
                </>}
                {step === 2 && <>
                    {input('bankAccount', 'Bank account number', 18)}{input('ifsc', 'IFSC', 11)}
                    <p>Seller Central stores these details for review. Bank verification requires a configured provider.</p>
                </>}
                {step === 3 && <>
                    {documentOptions.filter(([kind]) => kind !== 'business' || draft.merchantType !== 'individual').map(([kind, label]) => <label
                        key={kind} className="document-upload"
                        onDragOver={event => event.preventDefault()}
                        onDrop={event => { event.preventDefault(); void upload(kind, event.dataTransfer.files[0]); }}>
                        {label} {application.documentKinds.includes(kind) && '(uploaded)'}
                        <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} onChange={event => void upload(kind, event.target.files?.[0])} />
                    </label>)}
                    <label><input type="checkbox" disabled={busy} checked={accepted} onChange={event => setAccepted(event.target.checked)} />
                        I accept the <a href={application.terms.url} target="_blank" rel="noreferrer">seller terms and policies</a>.</label>
                </>}
            </div>
            <div className="theme-options">
                <button className="secondary" disabled={busy} onClick={() => void run(async () => {
                    const revision = await save();
                    setApplication(previous => previous && { ...previous, revision });
                }, 'Draft saved.')}>Save draft</button>
                {step < 3 ? <button className="secondary" disabled={busy} onClick={() => setStep(step + 1)}>Continue</button> :
                    <button className="secondary" disabled={!accepted || busy} onClick={() => void run(async () => {
                        const revision = await save();
                        setApplication(previous => previous && { ...previous, revision });
                        await onboardingRequest(path + '/submit', 'POST', { revision, termsVersion: application.terms.version });
                        setApplication(applicationSchema.parse(await onboardingRequest(path)));
                    }, 'Application submitted for review.')}>Submit for review</button>}
            </div>
        </>}
    </article>;
}

export default function MerchantOnboarding({ merchants }: { merchants: { id: string; name: string; role: string }[] }) {
    const owners = merchants.filter(merchant => merchant.role === 'owner');
    const [merchantId, setMerchantId] = useState(owners[0]?.id ?? '');
    if (!merchantId) return <article><p>Merchant owners can complete onboarding for their workspace.</p></article>;
    return <>
        {owners.length > 1 && <label>Merchant workspace<select value={merchantId} onChange={event => setMerchantId(event.target.value)}>
            {owners.map(merchant => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}
        </select></label>}
        <MerchantApplication key={merchantId} merchantId={merchantId} />
    </>;
}
