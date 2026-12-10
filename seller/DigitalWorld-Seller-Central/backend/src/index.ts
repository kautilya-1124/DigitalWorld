import mongoose from 'mongoose';
import { createApp, logger } from './app.js';
import { connectDatabase, isDatabaseReady } from './config/database.js';
import { ConfigurationError, parseEnv } from './config/env.js';
import { hasIndexes } from './models/identity.js';
import { Onboarding } from './models/onboarding.js';
import { storeModels } from './models/store.js';
import { productModels } from './models/product.js';
import { inventoryModels } from './models/inventory.js';
import { releaseExpiredReservations } from './services/inventory.js';
import { MerchantEvent } from './models/events.js';
import { attachMerchantEvents } from './sockets/merchant-events.js';
import { orderModels } from './models/order.js';
import { shippingModels } from './models/shipping.js';
import { paymentModels } from './models/payment.js';
import { settlementModels } from './models/settlement.js';
import { returnModels } from './models/returns.js';
import { messageModels } from './models/messages.js';
import { Promotion } from './models/promotion.js';
import { priceComparisonModels } from './models/price-comparison.js';
import { adminModels } from './models/admin.js';
import { AuthThrottle } from './models/auth-throttle.js';
import { ProductReview } from './models/review.js';
import { createAuthMail } from './services/mail.js';

function start() {
    const env = parseEnv(process.env);
    let identityPrepared = false;
    let onboardingPrepared = false;
    let storePrepared = false;
    let catalogPrepared = false;
    let inventoryPrepared = false;
    let eventsPrepared = false;
    let ordersPrepared = false;
    let shippingPrepared = false;
    let paymentsPrepared = false;
    let settlementsPrepared = false;
    let returnsPrepared = false;
    let messagesPrepared = false;
    let promotionsPrepared = false;
    let pricingPrepared = false;
    let adminPrepared = false;
    let reviewsPrepared = false;
    let authThrottlePrepared = env.AUTH_THROTTLE_STORE === 'memory';
    let stopping = false;
    const servicesReady = () => !stopping && isDatabaseReady() && identityPrepared;
    const inventoryReady = () => servicesReady() && catalogPrepared && inventoryPrepared;
    const eventsReady = () => servicesReady() && eventsPrepared;
    const ordersReady = () => inventoryReady() && storePrepared && eventsReady() && ordersPrepared && paymentsPrepared;
    const shippingReady = () => ordersReady() && shippingPrepared;
    const settlementsReady = () => ordersReady() && settlementsPrepared;
    const returnsReady = () => settlementsReady() && returnsPrepared;
    const app = createApp(env, isDatabaseReady, {
        ready: servicesReady, mail: createAuthMail(env),
        onboardingReady: () => servicesReady() && onboardingPrepared,
        storeReady: () => servicesReady() && storePrepared,
        catalogReady: () => servicesReady() && storePrepared && catalogPrepared,
        inventoryReady,
        platformReady: () => shippingReady() && returnsReady() && authThrottlePrepared && (!env.KYC_ENCRYPTION_KEY || onboardingPrepared),
        eventsReady,
        ordersReady,
        shippingReady,
        paymentsReady: returnsReady,
        settlementsReady: returnsReady,
        returnsReady,
        messagesReady: () => ordersReady() && messagesPrepared,
        promotionsReady: () => ordersReady() && promotionsPrepared,
        pricingReady: () => inventoryReady() && eventsReady() && pricingPrepared,
        adminReady: () => servicesReady() && adminPrepared,
        authThrottleReady: () => servicesReady() && authThrottlePrepared,
        reviewsReady: () => ordersReady() && reviewsPrepared,
    });
    const server = app.listen(env.PORT, env.HOST, () => {
        logger.info({ host: env.HOST, port: env.PORT }, 'seller API listening');
    });
    const stopEvents = attachMerchantEvents(server, env, eventsReady);
    server.requestTimeout = 30_000;
    server.headersTimeout = 15_000;
    server.setTimeout(45_000);
    server.on('error', (error: NodeJS.ErrnoException) => {
        logger.error({ code: error.code, port: env.PORT }, 'unable to bind seller API');
        process.exit(1);
    });

    let retry: NodeJS.Timeout | undefined;
    async function connect() {
        try {
            await connectDatabase(env);
            logger.info({ database: env.MONGODB_DB_NAME }, 'database connected');
            identityPrepared = await hasIndexes();
            if (!identityPrepared) logger.warn('identity indexes are unavailable');
            storePrepared = await hasIndexes(storeModels);
            if (!storePrepared) logger.warn('store indexes are unavailable');
            catalogPrepared = await hasIndexes(productModels);
            if (!catalogPrepared) logger.warn('catalog indexes are unavailable');
            inventoryPrepared = await hasIndexes(inventoryModels);
            if (!inventoryPrepared) logger.warn('inventory indexes are unavailable');
            eventsPrepared = await hasIndexes([MerchantEvent]);
            if (!eventsPrepared) logger.warn('merchant event indexes are unavailable');
            ordersPrepared = await hasIndexes(orderModels);
            if (!ordersPrepared) logger.warn('orders indexes are unavailable');
            shippingPrepared = await hasIndexes(shippingModels);
            if (!shippingPrepared) logger.warn('shipping indexes are unavailable');
            paymentsPrepared = await hasIndexes(paymentModels);
            if (!paymentsPrepared) logger.warn('payment indexes are unavailable');
            settlementsPrepared = await hasIndexes(settlementModels);
            if (!settlementsPrepared) logger.warn('settlement indexes are unavailable');
            returnsPrepared = await hasIndexes(returnModels);
            if (!returnsPrepared) logger.warn('return indexes are unavailable');
            messagesPrepared = await hasIndexes(messageModels);
            if (!messagesPrepared) logger.warn('message indexes are unavailable');
            promotionsPrepared = await hasIndexes([Promotion]);
            if (!promotionsPrepared) logger.warn('promotion indexes are unavailable');
            pricingPrepared = await hasIndexes(priceComparisonModels);
            if (!pricingPrepared) logger.warn('price comparison indexes are unavailable');
            adminPrepared = await hasIndexes(adminModels);
            if (!adminPrepared) logger.warn('administration indexes are unavailable');
            reviewsPrepared = await hasIndexes([ProductReview]);
            if (!reviewsPrepared) logger.warn('review indexes are unavailable');
            if (env.AUTH_THROTTLE_STORE === 'mongo') {
                authThrottlePrepared = await hasIndexes([AuthThrottle]);
                if (!authThrottlePrepared) logger.warn('shared auth throttle indexes are unavailable');
            }
            if (env.KYC_ENCRYPTION_KEY) {
                onboardingPrepared = await hasIndexes([Onboarding]);
                if (!onboardingPrepared) logger.warn('onboarding indexes are unavailable');
            }
        } catch (error) {
            logger.warn({ category: error instanceof Error ? error.name : 'UnknownError' }, 'database unavailable');
            if (!stopping) retry = setTimeout(() => void connect(), 15_000);
        }
    }
    if (env.MONGODB_URI) void connect();
    else logger.warn('MongoDB is missing from local configuration');
    mongoose.connection.on('error', () => logger.warn('database connection error'));

    let expiryRun: Promise<void> | undefined;
    const expiryTimer = env.INVENTORY_EXPIRY_WORKER === 'true' ? setInterval(() => {
        if (expiryRun || !inventoryReady()) return;
        expiryRun = releaseExpiredReservations().then(() => undefined, () => { logger.warn('reservation expiry scan failed'); })
            .finally(() => { expiryRun = undefined; });
    }, 30_000).unref() : undefined;

    const shutdown = () => {
        if (stopping) return;
        stopping = true;
        clearTimeout(retry);
        clearInterval(expiryTimer);
        stopEvents();
        setTimeout(() => process.exit(1), 12_000).unref();
        const inFlightExpiry = expiryRun;
        server.close(() => {
            void Promise.resolve(inFlightExpiry).then(() => mongoose.disconnect()).then(() => process.exit(0), () => process.exit(1));
        });
        server.closeIdleConnections();
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}

try {
    start();
} catch (error) {
    logger.error({ configuration: error instanceof ConfigurationError ? error.message : 'Startup configuration failed' });
    process.exitCode = 1;
}
