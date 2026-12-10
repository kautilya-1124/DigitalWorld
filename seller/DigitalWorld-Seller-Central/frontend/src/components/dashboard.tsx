'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { z } from 'zod';
import { modules, type DashboardSection as Module } from '../lib/navigation';
import { postAccount } from '../lib/account-api';
import AccountMenu from './account-menu';
import AccountActivity from './account-activity';
import AccountProfile from './account-profile';
const NotificationCenter = dynamic(() => import('./notification-center'));
const MerchantOnboarding = dynamic(() => import('./merchant-onboarding'));
const AdminReview = dynamic(() => import('./admin-review'));
const MerchantStore = dynamic(() => import('./merchant-store'));
const MerchantProducts = dynamic(() => import('./merchant-products'));
const MerchantInventory = dynamic(() => import('./merchant-inventory'));
const MerchantOrders = dynamic(() => import('./merchant-orders'));
const RecentOrders = dynamic(() => import('./recent-orders'));
const ShippingSettings = dynamic(() => import('./shipping-settings'));
const MerchantPayments = dynamic(() => import('./merchant-payments'));
const MerchantReporting = dynamic(() => import('./merchant-reporting'));
const MerchantMessages = dynamic(() => import('./merchant-messages'));
const MerchantPromotions = dynamic(() => import('./merchant-promotions'));
const MerchantPriceComparison = dynamic(() => import('./merchant-price-comparison'));
const MerchantAssistant = dynamic(() => import('./merchant-assistant'));
const healthSchema = z.object({ ok: z.boolean(), database: z.enum(['connected', 'disconnected']), service: z.string() });
type Health = z.infer<typeof healthSchema>;
const details: Record<Module, [string, string]> = {
    Overview: ['Business overview', 'Monitor your marketplace from one workspace.'],
    Onboarding: ['Merchant onboarding', 'Complete your application for marketplace approval.'],
    Store: ['Merchant store', 'Manage storefront details, policies, and staff permissions.'],
    Products: ['Product catalog', 'Manage listings for DigitalWorld and FashionWorld.'],
    Orders: ['Order management', 'Track incoming orders and fulfillment.'],
    Shipping: ['Shipping settings', 'Manage seller shipping methods and rates.'],
    Inventory: ['Inventory', 'Monitor stock and product variants.'],
    Analytics: ['Business analytics', 'Track performance using actual order data.'],
    Payments: ['Payments & settlements', 'Track verified payments and payouts.'],
    Marketing: ['Marketing', 'Manage campaigns and promotions.'],
    Pricing: ['Price comparison', 'Check competitor offers for your catalog variants.'],
    Messages: ['Messages', 'Manage customer conversations.'],
    Assistant: ['Merchant assistant', 'Find answers about your catalog, orders, and inventory.'],
    Settings: ['Workspace settings', 'Manage your dashboard preferences and account activity.'],
    Review: ['Platform administration', 'Manage merchant reviews and platform operations.'],
};
export default function Dashboard({ section, account, merchants }: {
    section: Module;
    account: { name: string; email: string; role: string };
    merchants: { id: string; name: string; status: string; role: string }[];
}) {
    const router = useRouter();
    useEffect(() => { void postAccount('session/rotate', {}); }, []);
    const [theme, setTheme] = useState('system');
    const [collapsed, setCollapsed] = useState(false);
    const [mobile, setMobile] = useState(false);
    const [search, setSearch] = useState('');
    const [health, setHealth] = useState<Health | null>(null);
    const [status, setStatus] = useState('Checking');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => { try { const t = localStorage.getItem('seller-theme'); if (t && ['system', 'dark', 'light'].includes(t)) setTheme(t); } catch {
  // Storage may be unavailable in restricted browser environments.
} }, []);
    function changeTheme(t: string) { setTheme(t); try { localStorage.setItem('seller-theme', t); } catch { /* Storage can be unavailable in restricted browsers. */ } }
    useEffect(() => {
        const controller = new AbortController();
        setStatus('Checking');
        setHealth(null);
        fetch('/seller-api/health', {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]),
            cache: 'no-store',
        }).then(async response => {
            if (!response.ok) throw new Error();
            return healthSchema.parse(await response.json());
        }).then(result => {
            setHealth(result);
            setStatus(result.ok ? 'Online' : 'Unhealthy');
        }).catch(() => { if (!controller.signal.aborted) setStatus('Unreachable'); });
        return () => controller.abort();
    }, [attempt]);
    function navigate(s: Module) { router.push(s === 'Overview' ? '/dashboard' : '/dashboard/' + s.toLowerCase()); setSearch(''); setMobile(false); }
    const availableModules = modules.filter(([name]) => name !== 'Review' || account.role === 'admin');
    const matches = availableModules.filter(([name]) => name.toLowerCase().includes(search.toLowerCase()));
    return <div className={`shell ${collapsed ? 'compact' : ''} ${mobile ? 'mobile-open' : ''}`} data-theme={theme}>
        <aside><div className="brand"><span className="logo">DW</span><div><b>Seller Central</b><small>MARKETPLACE</small></div></div><p className="nav-label">WORKSPACE</p><nav>{availableModules.map(([name, icon]) => <button key={name} title={name} aria-current={section === name ? 'page' : undefined} className={section === name ? 'active' : ''} onClick={() => navigate(name)}><span className="nav-icon">{icon}</span><span className="nav-text">{name}</span></button>)}</nav><div className="side-bottom"><span className="dot" /> <span className="nav-text">Development workspace</span></div></aside>
        <main><header><button className="icon desktop-toggle" aria-label="Toggle sidebar" onClick={() => setCollapsed(v => !v)}>☰</button><button className="icon mobile-toggle" aria-label="Toggle menu" onClick={() => setMobile(v => !v)}>☰</button><div className="search"><input aria-label="Search modules" placeholder="Search workspace…" value={search} onChange={e => setSearch(e.target.value)} />{search && <div className="dropdown">{matches.length ? matches.map(([n]) => <button key={n} onClick={() => navigate(n)}>{n}</button>) : <p>No matching modules</p>}</div>}</div><div className="header-right"><select aria-label="Color theme" value={theme} onChange={e => changeTheme(e.target.value)}><option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option></select><NotificationCenter merchants={merchants} /><AccountMenu name={account.name} email={account.email} /></div></header>
            <div className="content"><div className="breadcrumb">Workspace / {section}</div><div className="heading"><div><p className="eyebrow">SELLER WORKSPACE</p><h1>{details[section][0]}</h1><p>{details[section][1]}</p></div><button className="secondary" onClick={() => setAttempt(v => v + 1)}>↻ Check connection</button></div>
                {section === 'Pricing' ? <MerchantPriceComparison merchants={merchants} /> : section === 'Assistant' ? <MerchantAssistant merchants={merchants} /> : section === 'Marketing' ? <MerchantPromotions merchants={merchants} /> : section === 'Messages' ? <MerchantMessages merchants={merchants} /> : section === 'Analytics' ? <MerchantReporting merchants={merchants} /> : section === 'Payments' ? <MerchantPayments merchants={merchants} /> : section === 'Shipping' ? <ShippingSettings merchants={merchants} /> : section === 'Orders' ? <MerchantOrders merchants={merchants} /> : section === 'Inventory' ? <MerchantInventory merchants={merchants} /> : section === 'Products' ? <MerchantProducts merchants={merchants} /> : section === 'Store' ? <MerchantStore merchants={merchants} /> : section === 'Onboarding' ? <MerchantOnboarding merchants={merchants} /> : section === 'Review' ? <AdminReview /> : section === 'Overview' ? <><div className="hero"><div><p className="eyebrow">DIGITALWORLD × FASHIONWORLD</p><h2>Build your business.<br />Sell with confidence.</h2><p>{merchants.length === 1 ? merchants[0].name : merchants.length > 1 ? merchants.length + " merchant workspaces" : "No active merchant memberships"}</p></div><span className="hero-art" aria-hidden="true">◈</span></div><div className="panels"><article><h3>Sales performance</h3><p>View order activity, verified captures, and settlement totals by currency.</p><button className="secondary" onClick={() => navigate('Analytics')}>View performance report</button></article><article><h3>System status</h3><div className="status-row">Backend <strong>{status}</strong></div><div className="status-row">MongoDB <strong>{health?.database ?? 'Unknown'}</strong></div><div className="status-row">Authentication <strong>Signed in</strong></div><p className="muted">Health status is fetched from the existing backend.</p></article></div><RecentOrders merchantId={merchants[0]?.id} /></> : section === 'Settings' ? <><article><h3>Appearance</h3><p>Choose your preferred dashboard theme.</p><div className="theme-options">{['system', 'dark', 'light'].map(t => <button key={t} className={theme === t ? 'selected' : 'secondary'} onClick={() => changeTheme(t)}>{t}</button>)}</div><p>Preferences are stored in this browser.</p></article><AccountProfile name={account.name} email={account.email} /><AccountActivity /></> : null}
                <footer>DigitalWorld Seller Central</footer></div></main></div>;
}
