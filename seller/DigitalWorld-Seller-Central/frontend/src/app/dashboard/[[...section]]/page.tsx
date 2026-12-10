import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { z } from 'zod';
import Dashboard from '../../../components/dashboard';
import { modules } from '../../../lib/navigation';
import { sellerApiOrigin } from '../../../lib/server-api';

const sessionSchema = z.object({
    user: z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.enum(['merchant', 'admin']) }),
    merchants: z.array(z.object({ id: z.string(), name: z.string(), status: z.string(), role: z.string() })),
});

export default async function DashboardPage({ params }: { params: Promise<{ section?: string[] }> }) {
    const { section: path = [] } = await params;
    const section = modules.find(([label]) => label.toLowerCase() === (path[0] ?? 'overview'))?.[0];
    if (!section || path.length > 1) notFound();

    const jar = await cookies();
    const supportedCookies = ['__Host-seller-session', 'seller-session'];
    const cookie = supportedCookies.flatMap(name => {
        const value = jar.get(name)?.value;
        return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? [name + '=' + value] : [];
    }).join('; ');
    if (!cookie) redirect('/auth/login');

    const response = await fetch(sellerApiOrigin + '/api/v1/auth/session', {
        headers: { cookie },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);

    if (response?.status === 401) redirect('/auth/login');
    const result = sessionSchema.safeParse(response?.ok ? await response.json().catch(() => undefined) : undefined);
    if (!result.success) {
        return <main className="auth-screen"><article className="auth-panel">
            <h1>Seller workspace unavailable</h1>
            <p>We couldn’t verify your session. Try again when the seller API is available.</p>
            <Link href="/dashboard">Try again</Link>
        </article></main>;
    }
    if (section === 'Review' && result.data.user.role !== 'admin') notFound();
    return <Dashboard section={section} account={result.data.user} merchants={result.data.merchants} />;
}
