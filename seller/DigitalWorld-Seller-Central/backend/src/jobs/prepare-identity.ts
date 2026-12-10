import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { parseEnv } from '../config/env.js';
import { identityModels } from '../models/identity.js';
import { Onboarding } from '../models/onboarding.js';
import { storeModels } from '../models/store.js';
import { productModels } from '../models/product.js';
import { inventoryModels } from '../models/inventory.js';
import { MerchantEvent } from '../models/events.js';
import { orderModels } from '../models/order.js';
import { shippingModels } from '../models/shipping.js';
import { paymentModels } from '../models/payment.js';
import { settlementModels } from '../models/settlement.js';
import { returnModels } from '../models/returns.js';
import { messageModels } from '../models/messages.js';
import { Promotion } from '../models/promotion.js';
import { priceComparisonModels } from '../models/price-comparison.js';
import { adminModels } from '../models/admin.js';
import { AuthThrottle } from '../models/auth-throttle.js';
import { ProductReview } from '../models/review.js';
import { preparePerformanceIndexes } from './performance-indexes.js';

try {
    if (!process.argv.includes('--apply')) throw new Error('Explicit --apply is required');
    const env = parseEnv(process.env);
    if (!env.MONGODB_URI) throw new Error('Missing database configuration');
    await connectDatabase(env);
    for (const collection of [...identityModels, ...storeModels, ...productModels, ...inventoryModels, MerchantEvent, ...orderModels, ...shippingModels, ...paymentModels, ...settlementModels, ...returnModels, ...messageModels, Promotion, ...priceComparisonModels, ...adminModels, AuthThrottle, ProductReview, ...(env.KYC_ENCRYPTION_KEY ? [Onboarding] : [])]) {
        await collection.createCollection();
        await collection.createIndexes();
    }
    await preparePerformanceIndexes();
    console.log(JSON.stringify({ prepared: true, database: mongoose.connection.name }));
} catch (error) {
    console.error(JSON.stringify({ prepared: false, category: error instanceof Error ? error.name : 'UnknownError' }));
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
