'use client';

import Link from 'next/link';

export default function DashboardError({ reset }: { reset: () => void }) {
    return <main className="auth-screen"><article className="auth-panel">
        <h1>Dashboard temporarily unavailable</h1>
        <p>Try loading this page again.</p>
        <button onClick={reset}>Try again</button>
        <Link href="/dashboard">Return to overview</Link>
    </article></main>;
}
