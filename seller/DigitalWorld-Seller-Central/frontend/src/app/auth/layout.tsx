import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } };

export default function AccountLayout({ children }: { children: ReactNode }) {
    return <main className="auth-screen">{children}</main>;
}
