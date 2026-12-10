import { timingSafeEqual } from 'node:crypto';
import { ApiError } from './errors.js';
import { digest } from './identity.js';

export function storefrontAuthentication(token: string) {
    const expected = token ? Buffer.from(digest(token), 'hex') : undefined;
    return (authorization: string | undefined) => {
        if (!expected) throw new ApiError(503, 'STOREFRONT_NOT_CONNECTED', 'The storefront integration requires configuration.');
        const provided = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(authorization ?? '')?.[1];
        if (!provided || !timingSafeEqual(expected, Buffer.from(digest(provided), 'hex'))) {
            throw new ApiError(401, 'INTEGRATION_AUTH_REQUIRED', 'The storefront service must authenticate.');
        }
    };
}
