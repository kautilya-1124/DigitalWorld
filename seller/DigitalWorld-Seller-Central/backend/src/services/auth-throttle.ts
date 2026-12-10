import { createHmac } from 'node:crypto';
import type { Store } from 'express-rate-limit';
import { ApiError } from '../middleware/errors.js';
import { AuthThrottle } from '../models/auth-throttle.js';

export function mongoAuthThrottle(namespace: string, key: string, windowMs: number, ready: () => boolean): Store {
    const secret = Buffer.from(key, 'hex');
    const id = (identity: string) => createHmac('sha256', secret).update(namespace + '\0' + identity).digest('hex');
    const unavailable = () => new ApiError(503, 'AUTH_THROTTLE_UNAVAILABLE', 'Sign-in controls are temporarily unavailable. Try again shortly.');
    return {
        prefix: namespace,
        async increment(identity) {
            if (!ready()) throw unavailable();
            const _id = id(identity);
            const active = { $gt: ['$expiresAt', '$$NOW'] };
            const update = () => AuthThrottle.findOneAndUpdate({ _id }, [{ $set: {
                hits: { $cond: [active, { $add: ['$hits', 1] }, 1] },
                expiresAt: { $cond: [active, '$expiresAt', { $add: ['$$NOW', windowMs] }] },
            } }], { upsert: true, returnDocument: 'after' }).maxTimeMS(3000).lean();
            try {
                const row = await update().catch(error => {
                    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return update();
                    throw error;
                });
                if (!row) throw unavailable();
                return { totalHits: row.hits, resetTime: row.expiresAt };
            } catch { throw unavailable(); }
        },
        async decrement(identity) {
            await AuthThrottle.updateOne({ _id: id(identity), hits: { $gt: 0 } }, { $inc: { hits: -1 } });
        },
        async resetKey(identity) {
            await AuthThrottle.deleteOne({ _id: id(identity) });
        },
    };
}
