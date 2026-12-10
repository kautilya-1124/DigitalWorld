import { useEffect, useState } from 'react';
import { z } from 'zod';
import { sellerRequest } from './seller-api';

export const adminPath = '/admin/platform';
export const adminPage = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), next: z.string().nullable() });
export const recordId = z.string().regex(/^[a-f\d]{24}$/i);
export const timestamp = z.iso.datetime();
export const enumLabel = (value: string) => value.replaceAll('_', ' ').replaceAll('-', ' ');

export function useAdminData<T>(path: string, schema: z.ZodType<T>) {
    const [data, setData] = useState<T>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setError('');
        setData(undefined);
        void sellerRequest(path, 'GET', undefined, controller.signal).then(value => {
            if (!controller.signal.aborted) setData(schema.parse(value));
        }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
        return () => controller.abort();
    }, [path, schema, refresh]);
    const reload = () => setRefresh(current => current + 1);
    async function mutate(route: string, method: string, body: object) {
        setBusy(true);
        setError('');
        try { await sellerRequest(route, method, body); reload(); return true; }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'The change could not be saved.'); return false; }
        finally { setBusy(false); }
    }
    return { data, error, busy, mutate, reload };
}
