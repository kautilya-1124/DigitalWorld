import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase } from '../../src/config/database.js';
import { identityModels } from '../../src/models/identity.js';
import { Onboarding } from '../../src/models/onboarding.js';
import { storeModels } from '../../src/models/store.js';
import { productModels } from '../../src/models/product.js';
import { inventoryModels } from '../../src/models/inventory.js';
import { MerchantEvent } from '../../src/models/events.js';
import { orderModels } from '../../src/models/order.js';
import { shippingModels } from '../../src/models/shipping.js';
import { paymentModels } from '../../src/models/payment.js';
import { settlementModels } from '../../src/models/settlement.js';
import { returnModels } from '../../src/models/returns.js';
import { messageModels } from '../../src/models/messages.js';
import { Promotion } from '../../src/models/promotion.js';
import { priceComparisonModels } from '../../src/models/price-comparison.js';
import { adminModels } from '../../src/models/admin.js';
import { AuthThrottle } from '../../src/models/auth-throttle.js';
import { ProductReview } from '../../src/models/review.js';
import { preparePerformanceIndexes } from '../../src/jobs/performance-indexes.js';

export async function startLocalMongo(launchTimeout = 30_000) {
    const artifacts = resolve('.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    process.env.MONGOMS_PREFER_GLOBAL_PATH = 'false';
    process.env.TMPDIR = artifacts;
    process.env.TEMP = artifacts;
    process.env.TMP = artifacts;
    const dbPath = await mkdtemp(join(artifacts, 'mongo-'));
    const mongo = await MongoMemoryReplSet.create({
        instanceOpts: [{ dbPath, ip: '127.0.0.1', launchTimeout, args: ['--wiredTigerCacheSizeGB', '0.25'] }],
        binary: { downloadDir: join(artifacts, 'mongodb'), version: '8.0.12' },
        replSet: { count: 1, ip: '127.0.0.1' },
    });
    const close = async () => {
        try { await mongoose.disconnect(); }
        finally { await mongo.stop({ doCleanup: true, force: true }); }
    };
    try {
        const env = parseEnv({ NODE_ENV: 'test', MONGODB_URI: mongo.getUri(), MONGODB_DB_NAME: 'seller_isolated_test' });
        await connectDatabase(env);
        for (const collection of [...identityModels, Onboarding, ...storeModels, ...productModels, ...inventoryModels, MerchantEvent, ...orderModels, ...shippingModels, ...paymentModels, ...settlementModels, ...returnModels, ...messageModels, Promotion, ...priceComparisonModels, ...adminModels, AuthThrottle, ProductReview]) {
            await collection.createCollection();
            await collection.createIndexes();
        }
        await preparePerformanceIndexes();
        return close;
    } catch (error) {
        await close();
        throw error;
    }
}
