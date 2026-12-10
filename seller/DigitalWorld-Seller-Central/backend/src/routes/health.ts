import { Router } from 'express';

export function createHealthRouter(isDatabaseReady: () => boolean, isReady = isDatabaseReady) {
    const router = Router();
    router.use((_req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });
    router.get('/', (_req, res) => {
        res.json({ ok: true, service: 'seller-central', database: isDatabaseReady() ? 'connected' : 'disconnected' });
    });
    router.get('/live', (_req, res) => {
        res.json({ ok: true });
    });
    router.get('/ready', (_req, res) => {
        const ready = isReady();
        res.status(ready ? 200 : 503).json({ ok: ready });
    });
    return router;
}
