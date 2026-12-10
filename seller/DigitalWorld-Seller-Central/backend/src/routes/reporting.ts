import { Router } from 'express';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { ApiError } from '../middleware/errors.js';
import { authenticate, requireMerchant } from '../middleware/identity.js';
import { objectId } from '../services/catalog.js';
import { merchantReport, reportCsv } from '../services/reporting.js';

const rangeInput = z.object({
    from: z.iso.date(),
    to: z.iso.date(),
    format: z.enum(['json', 'csv']).default('json'),
}).strict().refine(({ from, to }) => {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    return days >= 0 && days < 366;
}, { message: 'Select an inclusive date range of at most 366 days.' });

export function createReportingRouter(env: Env, ready: () => boolean) {
    const router = Router();
    router.get('/merchants/:merchantId/reports/performance', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const { user } = await authenticate(req, env);
        const { merchant } = await requireMerchant(user._id, objectId.parse(req.params.merchantId), ['owner', 'manager']);
        if (!ready()) throw new ApiError(503, 'REPORTS_UNAVAILABLE', 'Performance reports are temporarily unavailable.');
        const { from, to, format } = rangeInput.parse(req.query);
        const report = await merchantReport(merchant._id, from, to);
        if (format === 'csv') res.attachment(`performance-${from}-${to}.csv`).type('text/csv').send(reportCsv(report.daily));
        else res.json(report);
    });
    return router;
}
