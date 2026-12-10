import { AuthActivity, Membership, Merchant } from '../models/identity.js';
import { Product } from '../models/product.js';
import { OrderReturn } from '../models/returns.js';

// These query indexes can be prepared independently of application readiness.
export async function preparePerformanceIndexes() {
    await Promise.all([
        Membership.collection.createIndex({ userId: 1, merchantId: 1 }, { name: 'membership_by_user' }),
        AuthActivity.collection.createIndex({ event: 1, createdAt: -1, _id: -1 }, { name: 'activity_by_event_time' }),
        Merchant.collection.createIndex({ status: 1, _id: -1 }, { name: 'merchant_by_status' }),
        OrderReturn.collection.createIndex({ state: 1, _id: -1 }, { name: 'return_by_state' }),
        Product.collection.createIndex({ merchantId: 1, currency: 1, priceMinor: 1, _id: 1 }, { name: 'product_price_by_currency' }),
        Product.collection.createIndex({ marketplace: 1, status: 1, _id: -1 }, { name: 'public_catalog_by_marketplace' }),
    ]);
}
