'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';

const OnboardingReview = dynamic(() => import('./onboarding-review'));
const CatalogReview = dynamic(() => import('./catalog-review'));
const PaymentReconciliation = dynamic(() => import('./payment-reconciliation'));
const MerchantDirectory = dynamic(() => import('./admin-merchant-operations').then(module => module.MerchantDirectory));
const ReturnOversight = dynamic(() => import('./admin-merchant-operations').then(module => module.ReturnOversight));
const DisputeQueue = dynamic(() => import('./admin-merchant-operations').then(module => module.DisputeQueue));
const PlatformSettings = dynamic(() => import('./admin-platform-settings').then(module => module.PlatformSettings));
const CommissionPolicies = dynamic(() => import('./admin-platform-settings').then(module => module.CommissionPolicies));
const PlatformOverview = dynamic(() => import('./admin-platform-monitor').then(module => module.PlatformOverview));
const PlatformAudit = dynamic(() => import('./admin-platform-monitor').then(module => module.PlatformAudit));

const views = {
    applications: { label: 'Merchant applications', Component: OnboardingReview },
    merchants: { label: 'Merchant directory', Component: MerchantDirectory },
    catalog: { label: 'Product listings', Component: CatalogReview },
    returns: { label: 'Returns', Component: ReturnOversight },
    disputes: { label: 'Disputes', Component: DisputeQueue },
    payments: { label: 'Payment exceptions', Component: PaymentReconciliation },
    commissions: { label: 'Commission policies', Component: CommissionPolicies },
    overview: { label: 'Platform overview', Component: PlatformOverview },
    activity: { label: 'Audit and security', Component: PlatformAudit },
    settings: { label: 'Platform settings', Component: PlatformSettings },
} as const;

export default function AdminReview() {
    const [view, setView] = useState<keyof typeof views>('applications');
    const { Component } = views[view];
    return <>
        <nav className="onboarding-steps" aria-label="Administration modules">
            {(Object.keys(views) as (keyof typeof views)[]).map(key => <button key={key} className="secondary" aria-pressed={view === key}
                onClick={() => setView(key)}>{views[key].label}</button>)}
        </nav>
        <Component />
    </>;
}
