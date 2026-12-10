import { notFound } from 'next/navigation';
import { AccountForm } from '../../../components/account-form';
import { accountActions } from '../../../lib/navigation';

export default async function AccountPage({ params }: { params: Promise<{ action: string }> }) {
    const { action } = await params;
    const selected = accountActions.find(item => item === action);
    if (!selected) notFound();
    return <AccountForm action={selected} />;
}
