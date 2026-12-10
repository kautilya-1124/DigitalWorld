import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import { localTermsPath, localTermsUrl, localTermsVersion, type Env } from './config/env.js';
import { ApiError, errorHandler } from './middleware/errors.js';
import { createHealthRouter } from './routes/health.js';
import { createIdentityRouter, createMerchantAccessRouter } from './routes/identity.js';
import { createOnboardingRouter } from './routes/onboarding.js';
import { createStoreRouter } from './routes/store.js';
import { createCatalogRouter } from './routes/catalog.js';
import { createInventoryRouter } from './routes/inventory.js';
import { createEventsRouter } from './routes/events.js';
import { createOrdersRouter } from './routes/orders.js';
import { createShippingRouter } from './routes/shipping.js';
import { createPaymentsRouter, createRazorpayWebhook } from './routes/payments.js';
import { createSettlementsRouter } from './routes/settlements.js';
import { createReturnsRouter } from './routes/returns.js';
import { createReportingRouter } from './routes/reporting.js';
import { createMessagesRouter } from './routes/messages.js';
import { createPromotionsRouter } from './routes/promotions.js';
import { createAssistantRouter } from './routes/assistant.js';
import { createPriceComparisonRouter } from './routes/price-comparison.js';
import { createAdminRouter } from './routes/admin.js';
import { createStorefrontRouter, storefrontEntryPoints } from './routes/storefront.js';
import type { AssistantProvider } from './services/assistant.js';
import type { PriceProvider } from './services/price-comparison.js';
import { eventPublisher } from './services/events.js';
import type { AuthMail } from './services/mail.js';

export const logger = pino({ base: undefined });

export function createApp(env: Env, isDatabaseReady: () => boolean, identity?: {
    ready: () => boolean;
    mail?: AuthMail;
    onboardingReady?: () => boolean;
    storeReady?: () => boolean;
    catalogReady?: () => boolean;
    inventoryReady?: () => boolean;
    platformReady?: () => boolean;
    eventsReady?: () => boolean;
    ordersReady?: () => boolean;
    shippingReady?: () => boolean;
    paymentsReady?: () => boolean;
    settlementsReady?: () => boolean;
    returnsReady?: () => boolean;
    messagesReady?: () => boolean;
    promotionsReady?: () => boolean;
    assistantProvider?: AssistantProvider;
    pricingProvider?: PriceProvider;
    pricingReady?: () => boolean;
    adminReady?: () => boolean;
    authThrottleReady?: () => boolean;
    reviewsReady?: () => boolean;
}) {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', env.TRUST_PROXY_HOPS);
    app.use((req, res, next) => {
        const requestId = randomUUID();
        const started = performance.now();
        res.locals.requestId = requestId;
        res.set('X-Request-ID', requestId);
        res.once('finish', () => {
            if (env.NODE_ENV !== 'test') {
                logger.info({ requestId, method: req.method, status: res.statusCode, ms: Math.round(performance.now() - started) }, 'request completed');
            }
        });
        next();
    });
    app.use(helmet());
    app.use(cors({ origin: (origin, decide) => decide(null, origin === env.FRONTEND_ORIGIN), credentials: true }));
    app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
    if (env.KYC_TERMS_URL === localTermsUrl(env) && env.KYC_TERMS_VERSION === localTermsVersion) {
        app.get('/api' + localTermsPath, (_req, res) => {
            res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8">
                <title>Seller Central local test terms</title>
                <h1>Seller Central local test terms</h1><p>Version: ${localTermsVersion}</p>
                <p>This page is for testing the onboarding workflow in development. Use sample business details and test documents only.</p>
                <p>Approval in this environment is for testing and does not authorize live selling.</p></html>`);
        });
    }
    app.use('/api/health', createHealthRouter(isDatabaseReady, identity?.platformReady ?? identity?.ready));
    const ipLimit = () => rateLimit({
        windowMs: 60_000,
        limit: 100,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again later.')),
    });
    const identityReady = identity?.ready ?? (() => false);
    const eventsReady = identity?.eventsReady ?? (() => false);
    const publish = eventPublisher(eventsReady);
    const paymentsReady = identity?.paymentsReady ?? (() => false);
    const promotionsReady = identity?.promotionsReady ?? (() => false);
    app.use('/api/v1/webhooks/razorpay', ipLimit(), createRazorpayWebhook(env, paymentsReady, publish));
    app.use(ipLimit());
    app.use(express.json({ limit: '1mb', inflate: false }));
    const logDeliveryFailure = (requestId: string) => logger.warn({ requestId }, 'account mail delivery failed');
    app.use('/api/v1/auth', createIdentityRouter(env, identityReady, identity?.mail, logDeliveryFailure, identity?.authThrottleReady ?? (() => false)));
    app.get('/api/v1/integrations/entry-points', (_req, res) => { res.json(storefrontEntryPoints(env)); });
    app.use('/api/v1', (_req, _res, next) => {
        if (!identityReady()) return next(new ApiError(503, 'AUTH_UNAVAILABLE', 'Account services are temporarily unavailable.'));
        next();
    },
    createMerchantAccessRouter(env),
    createOnboardingRouter(env, identity?.onboardingReady ?? (() => false), publish),
    createStoreRouter(env, identity?.storeReady ?? (() => false), identity?.mail, logDeliveryFailure),
    createCatalogRouter(env, identity?.catalogReady ?? (() => false), publish),
    createInventoryRouter(env, identity?.inventoryReady ?? (() => false), publish),
    createEventsRouter(env, eventsReady),
    createOrdersRouter(env, identity?.ordersReady ?? (() => false), publish, promotionsReady),
    createShippingRouter(env, identity?.shippingReady ?? (() => false), publish),
    createPaymentsRouter(env, paymentsReady),
    createSettlementsRouter(env, identity?.settlementsReady ?? (() => false)),
    createReturnsRouter(env, identity?.returnsReady ?? (() => false), publish),
    createReportingRouter(env, identity?.returnsReady ?? (() => false)),
    createMessagesRouter(env, identity?.messagesReady ?? (() => false), publish),
    createPromotionsRouter(env, promotionsReady),
    createAssistantRouter(env, { provider: identity?.assistantProvider, inventoryReady: identity?.inventoryReady,
        reportsReady: identity?.returnsReady, catalogReady: identity?.catalogReady }),
    createPriceComparisonRouter(env, { provider: identity?.pricingProvider, inventoryReady: identity?.inventoryReady,
        storageReady: identity?.pricingReady, publish }),
    createStorefrontRouter(env, { catalog: identity?.catalogReady, orders: identity?.ordersReady, payments: paymentsReady,
        shipping: identity?.shippingReady, returns: identity?.returnsReady, reviews: identity?.reviewsReady }),
    createAdminRouter(env, { ready: identity?.adminReady ?? (() => false), database: isDatabaseReady, publish,
        readiness: { Identity: identityReady, Catalog: identity?.catalogReady ?? (() => false), Inventory: identity?.inventoryReady ?? (() => false),
            Orders: identity?.ordersReady ?? (() => false), Returns: identity?.returnsReady ?? (() => false), Payments: paymentsReady,
            Notifications: eventsReady, Administration: identity?.adminReady ?? (() => false) } }));
    app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Not found')));
    app.use(errorHandler(requestId => logger.error({ requestId }, 'request failed')));
    return app;
}
