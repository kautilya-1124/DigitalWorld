export class SellerApiError extends Error {
    constructor(message: string, public readonly status: number) {
        super(message);
        this.name = 'SellerApiError';
    }
}

export async function sellerRequest(path: string, method = 'GET', body?: object, signal?: AbortSignal) {
    const response = await fetch('/seller-api/v1' + path, {
        method,
        cache: 'no-store',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const data: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);
    if (!response.ok) {
        const detail = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
            ? data.error : 'The seller API is unavailable. Try again.';
        throw new SellerApiError(detail, response.status);
    }
    return data;
}

export async function fileBase64(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}
