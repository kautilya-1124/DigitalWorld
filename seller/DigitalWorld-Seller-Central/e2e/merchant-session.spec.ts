import { expect, test, type APIRequestContext } from '@playwright/test';
import axe from 'axe-core';
import type { Server } from 'node:http';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { createApp } from '../backend/src/app.js';
import { parseEnv } from '../backend/src/config/env.js';
import { Merchant, User } from '../backend/src/models/identity.js';
import { Balance, Variant, Warehouse } from '../backend/src/models/inventory.js';
import { SellerOrder } from '../backend/src/models/order.js';
import { Product, productRecord } from '../backend/src/models/product.js';
import { SettlementEntry } from '../backend/src/models/settlement.js';
import { Store } from '../backend/src/models/store.js';
import { productFields } from '../backend/src/services/catalog.js';
import { attachMerchantEvents } from '../backend/src/sockets/merchant-events.js';
import { startLocalMongo } from '../backend/test/support/local-mongo.js';

let closeMongo: (() => Promise<void>) | undefined;
let server: Server | undefined;
let verification: string | undefined;
let stopEvents: (() => void) | undefined;
const origin = 'http://127.0.0.1:3100';
const apiPort = Number(process.env.SELLER_E2E_API_PORT ?? 5000);
const storefrontToken = 's'.repeat(48);
const razorpayAccount = 'acc_browsercase01';
const razorpaySecret = randomBytes(32).toString('base64url');

test.beforeAll(async () => {
    test.setTimeout(240_000);
    closeMongo = await startLocalMongo(60_000);
});

test.beforeEach(async ({ baseURL }, testInfo) => {
    verification = undefined;
    const env = parseEnv({
        NODE_ENV: 'test', FRONTEND_ORIGIN: baseURL ?? origin, KYC_ENCRYPTION_KEY: 'b'.repeat(64),
        KYC_TERMS_URL: 'https://example.test/seller-terms', KYC_TERMS_VERSION: 'browser-fixture',
        ORDERS_ENCRYPTION_KEY: 'b'.repeat(64), STOREFRONT_INTEGRATION_TOKEN: storefrontToken,
        ...(testInfo.tags.includes('@reconciliation') && { RAZORPAY_ACCOUNT_ID: razorpayAccount, RAZORPAY_WEBHOOK_SECRET: razorpaySecret }),
    });
    const app = createApp(env, () => Boolean(closeMongo), {
        ready: () => Boolean(closeMongo),
        onboardingReady: () => Boolean(closeMongo),
        storeReady: () => Boolean(closeMongo),
        catalogReady: () => Boolean(closeMongo),
        reviewsReady: () => Boolean(closeMongo),
        inventoryReady: () => Boolean(closeMongo),
        eventsReady: () => Boolean(closeMongo),
        paymentsReady: () => Boolean(closeMongo),
        settlementsReady: () => Boolean(closeMongo),
        ordersReady: () => Boolean(closeMongo),
        shippingReady: () => Boolean(closeMongo),
        returnsReady: () => Boolean(closeMongo),
        messagesReady: () => Boolean(closeMongo),
        promotionsReady: () => Boolean(closeMongo),
        pricingReady: () => Boolean(closeMongo),
        adminReady: () => Boolean(closeMongo),
        pricingProvider: {
            policy: { source: 'Isolated browser provider', account: 'browser-pricing', monthlyLimit: 10, cacheSeconds: 60, retentionSeconds: 120 },
            search: async () => ({ observedAt: new Date().toISOString(), offers: [{ gtin: '012345678905', brand: 'Fixture brand', model: 'Camera-01',
                attributes: {}, currency: 'INR', condition: 'new', retailer: 'Fixture retailer', url: 'https://retailer.example.test/camera-01', priceMinor: 45000 }] }),
        },
        mail: async (_email, purpose, token) => { if (purpose === 'verify') verification = token; },
    });
    await new Promise<void>((resolve, reject) => {
        const candidate = app.listen(apiPort, '127.0.0.1', () => { server = candidate; resolve(); });
        candidate.once('error', reject);
    });
    stopEvents = attachMerchantEvents(server!, env, () => Boolean(closeMongo));
});

test.afterEach(async () => {
    stopEvents?.();
    stopEvents = undefined;
    const active = server;
    server = undefined;
    if (active) await new Promise<void>((resolve, reject) => active.close(error => error ? reject(error) : resolve()));
});

test.afterAll(async () => {
    await closeMongo?.();
});

test('merchant verification, login, theme, mobile deep links, and logout', async ({ page }) => {
    const email = 'browser-seller@example.test';
    const password = 'isolated browser test phrase';
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error' && /hydration/i.test(message.text())) errors.push(message.text());
    });
    const signInPage = await page.goto('/dashboard/products');
    await expect(page).toHaveURL(/\/auth\/login$/);
    expect(signInPage?.headers()['x-frame-options']).toBe('DENY');
    expect(signInPage?.headers()['referrer-policy']).toBe('no-referrer');
    expect(signInPage?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    await page.getByRole('link', { name: 'Start selling' }).click();
    await page.getByLabel('Full name').fill('Browser Fixture');
    await page.getByLabel('Business name').fill('Isolated Browser Merchant');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password').fill(password);
    await page.getByRole('button', { name: 'Create a merchant account' }).click();
    await expect(page.getByRole('status')).toContainText('verification link');
    expect(verification).toBeDefined();
    await page.goto('/auth/verify#token=' + verification);
    await page.getByRole('button', { name: 'Verify your email' }).click();
    await expect(page.getByRole('status')).toContainText('Your email is verified.');
    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await Promise.all([
        page.waitForURL('**/dashboard', { timeout: 15_000 }),
        page.getByRole('button', { name: 'Sign in' }).click(),
    ]);
    await expect(page.getByRole('heading', { name: 'Business overview' })).toBeVisible();
    await expect(page.getByText('Isolated Browser Merchant')).toBeVisible();
    await page.getByLabel('Color theme').selectOption('dark');
    await page.reload();
    await expect(page.getByLabel('Color theme')).toHaveValue('dark');
    const desktopViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 1360, height: 650 });
    await page.getByRole('button', { name: /Products$/ }).click();
    await expect(page.getByRole('heading', { name: 'Product catalog' })).toBeVisible();
    const sidebar = page.getByRole('complementary');
    const settings = sidebar.getByRole('button', { name: /Settings$/ });
    await settings.scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport({ ratio: 1 });
    expect(await sidebar.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.setViewportSize(desktopViewport);
    await page.getByRole('button', { name: 'Onboarding' }).click();
    await page.getByLabel('Contact name').fill('Isolated browser applicant');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByRole('status')).toHaveText('Draft saved.');
    await page.reload();
    await expect(page.getByLabel('Contact name')).toHaveValue('Isolated browser applicant');
    await Merchant.updateOne({ name: 'Isolated Browser Merchant' }, { $set: { status: 'approved' } });
    await page.getByRole('button', { name: 'Store', exact: false }).click();
    await page.getByLabel('Store address').fill('isolated-browser-shop');
    await page.getByLabel('Description').fill('Browser fixture only.');
    await page.getByLabel('Shipping policy').fill('Fixture shipping.');
    await page.getByLabel('Return policy').fill('Fixture returns.');
    await page.getByLabel('Visibility').selectOption('published');
    await page.getByRole('button', { name: 'Create store' }).click();
    await page.getByRole('link', { name: 'View published store' }).click();
    await expect(page).toHaveURL(/\/stores\/isolated-browser-shop$/);
    await expect(page.getByRole('heading', { name: 'Isolated Browser Merchant' })).toBeVisible();
    await page.goto('/dashboard');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await page.getByRole('button', { name: 'Products' }).click();
    await expect(page).toHaveURL(/\/dashboard\/products$/);
    await expect(page.getByRole('heading', { name: 'Product catalog' })).toBeVisible();
    await page.getByRole('button', { name: 'Create product' }).click();
    await page.getByLabel('Product name', { exact: true }).fill('Disposable browser product');
    await page.getByLabel('SKU', { exact: true }).fill('BROWSER-DRAFT');
    const editor = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'New product draft' }) });
    await editor.getByRole('combobox', { name: /^Category/ }).selectOption('electronics', { timeout: 10_000 });
    await page.getByRole('button', { name: 'Create draft' }).click();
    await expect(page.getByRole('button', { name: 'Disposable browser product' })).toBeVisible();
    await page.getByRole('button', { name: 'Add variant' }).click();
    await page.getByLabel('Variant code').fill('STANDARD');
    await page.getByRole('button', { name: 'Save variant' }).click();
    await expect(page.getByText('BROWSER-DRAFT:STANDARD', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await page.getByRole('button', { name: 'Inventory' }).click();
    await page.getByLabel('Warehouse name').fill('Fixture warehouse');
    await page.getByLabel('Warehouse code').fill('WH-BROWSER');
    await page.getByLabel('Street address').fill('Fixture street');
    await page.getByLabel('City', { exact: true }).fill('Fixture city');
    await page.getByLabel('State', { exact: true }).fill('Fixture state');
    await page.getByLabel('PIN code').fill('100000');
    await page.getByRole('button', { name: 'Add warehouse' }).click();
    await expect(page.getByText('Warehouse saved.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Notifications' }).click();
    await expect(page.getByText('Connection · Live')).toBeVisible({ timeout: 12_000 });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const adjust = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Adjust inventory' }) });
    await adjust.getByRole('combobox', { name: /^Variant/ }).selectOption({ label: 'BROWSER-DRAFT:STANDARD' }, { timeout: 10_000 });
    await adjust.getByRole('combobox', { name: /^Warehouse/ }).selectOption({ label: 'Fixture warehouse' }, { timeout: 10_000 });
    await adjust.getByLabel('Quantity').fill('3');
    await adjust.getByRole('button', { name: 'Save adjustment' }).click();
    await expect(page.getByText('Inventory adjustment saved.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Notifications' }).click();
    await expect(page.getByText('Stock updated', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await page.getByRole('button', { name: 'Payments' }).click();
    await expect(page.getByRole('heading', { name: 'Order payment history' })).toBeVisible();
    await expect(page.getByText('Razorpay verification requires configuration.')).toBeVisible();
    await expect(page.getByText('No settlement entries have been posted.')).toBeVisible();
    await page.getByRole('button', { name: 'Merchant account' }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/login$/);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/auth\/login$/);
    expect(errors).toEqual([]);
});

test('protects administration and applies merchant status and registration settings', async ({ page }) => {
    const email = 'administrator-browser@example.test';
    const password = 'isolated administrator browser phrase';
    const headers = { Origin: origin };
    const auth = '/seller-api/v1/auth';
    expect((await page.request.post(auth + '/register', { headers, data: { email, password,
        name: 'Admin test operator', merchantName: 'Admin fixture workspace' } })).status()).toBe(202);
    expect((await page.request.post(auth + '/verify', { headers, data: { token: verification } })).status()).toBe(204);
    expect((await page.request.post(auth + '/login', { headers, data: { email, password } })).status()).toBe(204);
    expect((await page.request.get('/seller-api/v1/admin/platform/merchants')).status()).toBe(403);
    await User.updateOne({ email }, { role: 'admin' });
    await Merchant.create({ name: 'Target fixture merchant', status: 'approved' });
    await page.goto('/dashboard/review');
    await expect(page.getByRole('heading', { name: 'Platform administration' })).toBeVisible();
    const directory = page.getByRole('button', { name: 'Merchant directory' });
    await expect(async () => {
        await directory.click({ timeout: 3000 });
        await expect(directory).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 });
    }).toPass({ timeout: 12_000 });
    await expect(page.getByRole('heading', { name: 'Merchant directory' })).toBeVisible();
    const suspend = page.getByRole('button', { name: 'Suspend Target fixture merchant' });
    await expect(suspend).toBeVisible();
    await suspend.click();
    await page.getByRole('button', { name: 'Confirm suspension' }).click();
    await expect(page.getByRole('button', { name: 'Reactivate Target fixture merchant' })).toBeVisible();
    await page.getByRole('button', { name: 'Reactivate Target fixture merchant' }).click();
    await page.getByRole('button', { name: 'Confirm reactivation' }).click();
    await expect(page.getByRole('button', { name: 'Suspend Target fixture merchant' })).toBeVisible();
    await page.getByRole('button', { name: 'Platform settings' }).click();
    await page.getByRole('button', { name: 'Pause registrations' }).click();
    await expect(page.getByText('New merchant registration is paused.')).toBeVisible();
    await page.getByRole('button', { name: 'Resume registrations' }).click();
    await expect(page.getByText('New merchant registration is open.')).toBeVisible();
    await page.getByRole('button', { name: 'Audit and security' }).click();
    await expect(page.getByRole('rowheader', { name: 'merchant suspended' })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'merchant reactivated' })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 900 });
    await expect(page.getByRole('region', { name: 'Administrative actions' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('shows the signed-in merchant settlement statement and records a return', async ({ page }) => {
    const email = 'settlement-browser@example.test';
    const password = 'isolated settlement browser passphrase';
    const merchantName = 'Isolated settlement browser merchant';
    const auth = '/seller-api/v1/auth';
    const headers = { Origin: origin };
    const register = await page.request.post(auth + '/register', {
        headers, data: { name: 'Settlement fixture', merchantName, email, password },
    });
    expect(register.status()).toBe(202);
    expect(verification).toBeTruthy();
    const verify = await page.request.post(auth + '/verify', { headers, data: { token: verification } });
    expect(verify.status()).toBe(204);
    const login = await page.request.post(auth + '/login', { headers, data: { email, password } });
    expect(login.status()).toBe(204);
    const merchant = await Merchant.findOne({ name: merchantName }).orFail();
    const orderId = new Types.ObjectId();
    await SettlementEntry.create({
        orderId, merchantId: merchant._id, paymentId: new Types.ObjectId(),
        policyId: new Types.ObjectId(), policyVersion: 'browser-fixture-v1', kind: 'earning',
        currency: 'INR', grossMinor: 48000, commissionMinor: 3600,
        transactionFeeMinor: 820, shippingDeductionMinor: 160, netMinor: 43420,
    });
    await page.goto('/dashboard/payments');
    await expect(page.getByRole('heading', { name: 'Settlement statement' })).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: orderId.toString() });
    await expect(row).toContainText('browser-fixture-v1');
    await expect(row).toContainText('434.20');
    await SellerOrder.create({
        _id: orderId, merchantId: merchant._id,
        marketplace: 'DIGITALWORLD', externalOrderId: 'RETURN-BROWSER-01', currency: 'INR', totalMinor: 48000,
        lines: [], history: [], paymentMethod: 'online', payment: 'paid', fulfillment: 'delivered', reservationExpiresAt: new Date(),
    });
    await page.goto('/dashboard/orders');
    await page.getByRole('button', { name: 'RETURN-BROWSER-01' }).click();
    await page.getByLabel('Requested refund in INR minor units').fill('10000');
    await page.getByLabel('Return reason').fill('An isolated browser fixture return');
    await page.getByRole('button', { name: 'Request return' }).click();
    await expect(page.getByText('requested', { exact: true })).toBeVisible();
    await page.getByLabel('Review note').fill('Fixture approved');
    await page.getByRole('button', { name: 'Save decision' }).click();
    await expect(page.getByText('approved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open order conversation' }).click();
    await page.getByLabel('Reply').fill('Fixture merchant reply');
    await page.getByRole('button', { name: 'Post reply' }).click();
    await expect(page.getByText('Fixture merchant reply', { exact: true })).toBeVisible();
    const customer = await page.request.post('/seller-api/v1/integrations/order-messages/' + orderId +
        '?marketplace=DIGITALWORLD&externalOrderId=RETURN-BROWSER-01', {
        headers: { Authorization: 'Bearer ' + storefrontToken },
        data: { clientId: randomUUID(), body: 'Fixture customer message' },
    });
    expect(customer.status()).toBe(201);
    await page.goto('/dashboard/messages');
    await expect(page.getByText('Unread', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'RETURN-BROWSER-01' }).click();
    await expect(page.getByText('Fixture customer message', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Mark as read' }).click();
    await expect(page.getByRole('button', { name: 'Mark as read' })).toHaveCount(0);
    await page.goto('/dashboard/analytics');
    await expect(page.getByRole('heading', { name: 'Totals by currency' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'INR' }).first()).toContainText('434.20');
    for (const width of [320, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.getByRole('region', { name: 'Currency totals table' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByRole('region', { name: 'Currency totals table' }).focus();
    await expect(page.getByRole('region', { name: 'Currency totals table' })).toBeFocused();
    const [csv] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('link', { name: 'Download performance CSV' }).click(),
    ]);
    expect(csv.suggestedFilename()).toMatch(/^performance-.*\.csv$/);
    await page.getByLabel('From date (UTC)').fill('2020-01-01');
    await page.getByLabel('To date (UTC)').fill('2020-01-01');
    await page.getByRole('button', { name: 'Run report' }).click();
    await expect(page.getByText('No activity for this date range.')).toBeVisible();
});

test('redeems a coupon and checks Assistant and Pricing against the saved variant', async ({ page }) => {
    const email = 'promo-browser@example.test';
    const password = 'isolated promotion browser passphrase';
    const merchantName = 'Isolated promotion merchant';
    const headers = { Origin: origin };
    const api = '/seller-api/v1';
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') errors.push(new URL(message.location().url || origin, origin).pathname + ' ' + message.text());
    });
    expect((await page.request.post(api + '/auth/register', {
        headers, data: { name: 'Promotion fixture', merchantName, email, password },
    })).status()).toBe(202);
    expect((await page.request.post(api + '/auth/verify', { headers, data: { token: verification } })).status()).toBe(204);
    expect((await page.request.post(api + '/auth/login', { headers, data: { email, password } })).status()).toBe(204);
    const merchant = await Merchant.findOneAndUpdate({ name: merchantName }, { status: 'approved' }).orFail();
    await Store.create({ merchantId: merchant._id, slug: 'promo-browser-store', name: merchantName, status: 'published' });
    const product = await Product.create({ ...productRecord(productFields.parse({ name: 'Fixture camera', sku: 'PROMO-CAMERA',
        marketplace: 'DIGITALWORLD', category: 'cameras', priceMinor: 50000, currency: 'INR', brand: 'Fixture brand',
        specs: [{ name: 'Model', value: 'Camera-01' }, { name: 'Condition', value: 'New' }] })), merchantId: merchant._id, status: 'published' });
    const variant = await Variant.create({ merchantId: merchant._id, productId: product._id, sku: 'PROMO-CAMERA:ONLY', priceMinor: 50000, currency: 'INR' });
    const warehouse = await Warehouse.create({ merchantId: merchant._id, name: 'Promo test warehouse', code: 'PROMO-WH',
        address: { line: 'Test address', city: 'Test City', state: 'Test Region', postalCode: '100000' } });
    await Balance.create({ merchantId: merchant._id, variantId: variant._id, warehouseId: warehouse._id, available: 3 });

    await page.goto('/dashboard/marketing');
    await expect(page.getByText('No campaigns yet.')).toBeVisible();
    await page.getByLabel('Campaign name').fill('Camera coupon');
    await page.getByLabel('Discount type').selectOption('fixed');
    await page.getByLabel('Discount amount').fill('12.34');
    await page.getByLabel('Coupon code').fill('fixture-cam');
    await page.getByLabel('Maximum uses').fill('1');
    await page.getByLabel('Eligible items').selectOption('product');
    await page.getByLabel('Product name or SKU').fill('PROMO-CAMERA');
    await page.getByRole('button', { name: 'Find published products' }).click();
    await page.getByLabel('Published product').selectOption(product.id);
    await page.getByLabel('Starts (local time)').fill('2020-01-01T00:00');
    await page.getByLabel('Ends (local time)').fill('2099-01-01T00:00');
    await page.getByRole('button', { name: 'Create campaign' }).click();
    await expect(page.getByRole('status')).toContainText('Campaign created.');
    await page.getByRole('button', { name: 'Enable Camera coupon' }).click();
    const row = page.getByRole('row', { name: /Camera coupon/ });
    await expect(row).toContainText('active');

    const integration = api + '/integrations/orders';
    const storefrontHeaders = { Authorization: 'Bearer ' + storefrontToken };
    const data = { marketplace: 'DIGITALWORLD', paymentMethod: 'cod', lines: [{ variantId: variant.id, quantity: 1 }],
        coupon: { merchantId: merchant.id, code: 'FIXTURE-CAM' } };
    const quote = await page.request.post(integration + '/quote', { headers: storefrontHeaders, data });
    expect(quote.status()).toBe(200);
    const { quoteId, groups } = await quote.json();
    expect(groups[0].totalMinor).toBe(48766);
    const order = await page.request.post(integration, { headers: storefrontHeaders, data: { ...data, quoteId,
        externalOrderId: 'PROMO-BROWSER-01', recipient: { name: 'Test recipient', phone: '0000000000', line: 'Test address',
            city: 'Test City', state: 'Test Region', postalCode: '100000', country: 'IN' } } });
    expect(order.status()).toBe(201);
    await page.getByRole('button', { name: 'Refresh campaigns' }).click();
    await expect(row).toContainText('exhausted');
    await expect(row).toContainText('1 / 1');
    await expect(row).toContainText('12.34 discounted');
    const region = page.getByRole('region', { name: 'Discount campaigns' });
    for (const width of [320, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(region).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await region.focus();
    await expect(region).toBeFocused();
    await page.goto('/dashboard/assistant');
    await expect(page.getByRole('heading', { name: 'Merchant assistant' })).toBeVisible();
    await expect(page.getByText(/An approved AI provider is required/)).toBeVisible();
    await page.getByRole('textbox', { name: 'Question' }).fill('Which items are low on stock?');
    await page.getByRole('button', { name: 'Ask assistant' }).click();
    await expect(page.getByText(/PROMO-CAMERA:ONLY at PROMO-WH has 2 available/)).toBeVisible();
    await page.getByRole('textbox', { name: 'Question' }).fill('How many orders did I receive in the last 7 days?');
    await page.getByRole('button', { name: 'Ask assistant' }).click();
    await expect(page.getByText(/1 order totaling .*487\.66/)).toBeVisible();
    await page.setViewportSize({ width: 320, height: 900 });
    await expect(page.getByRole('heading', { name: 'Orders placed' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.goto('/dashboard/pricing');
    await expect(page.getByRole('heading', { name: 'Price comparison' })).toBeVisible();
    await expect(page.getByText('Offer source Isolated browser provider')).toBeVisible();
    await page.getByRole('textbox', { name: 'Variant SKU' }).fill(variant.sku);
    await page.getByRole('button', { name: 'Check variant' }).click();
    await expect(page.getByRole('heading', { name: variant.sku })).toBeVisible();
    await expect(page.getByText(/Your listing price is .*500\.00/)).toBeVisible();
    await expect(page.getByText(/Save a valid GTIN/)).toBeVisible();
    await Variant.updateOne({ _id: variant._id }, { barcode: '012345678905' });
    await page.getByRole('button', { name: 'Check variant' }).click();
    await page.getByRole('button', { name: 'Search offers for ' + variant.sku }).click();
    await expect(page.getByRole('link', { name: 'Fixture retailer' })).toHaveAttribute('href', 'https://retailer.example.test/camera-01');
    await expect(page.getByText(/Your price is .*50\.00 above the lowest comparable offer/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lowest observed price' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const longSku = 'P'.repeat(64) + ':' + 'V'.repeat(64);
    await Variant.updateOne({ _id: variant._id }, { sku: longSku });
    await page.getByRole('textbox', { name: 'Variant SKU' }).fill(longSku);
    await page.getByRole('button', { name: 'Check variant' }).click();
    await expect(page.getByRole('heading', { name: longSku })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(errors).toEqual([]);
});

test('register form validates by keyboard and passes scoped automated accessibility checks', async ({ page }) => {
    for (const [width, colorScheme] of [[320, 'dark'], [1440, 'light']] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/auth/register');
        await expect(page.getByRole('heading', { name: 'Create a merchant account' })).toBeVisible();
        const name = page.getByLabel('Full name');
        const business = page.getByLabel('Business name');
        await name.focus();
        await page.keyboard.press('Tab');
        await expect(business).toBeFocused();
        await name.fill('Keyboard fixture');
        await business.fill('Keyboard workspace');
        await page.getByLabel('Email', { exact: true }).fill('keyboard@example.test');
        await page.getByLabel('Password', { exact: true }).fill('fixture first passphrase');
        await page.getByLabel('Confirm password').fill('fixture second passphrase');
        await page.getByLabel('Confirm password').press('Enter');
        await expect(page.getByRole('article').getByRole('alert')).toHaveText('The passwords must match.');
        await page.addScriptTag({ content: axe.source });
        const violations = await page.evaluate(async () => {
            const { axe } = window as Window & { axe: typeof import('axe-core') };
            const result = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
            return result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }));
        });
        expect(violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
});

test('connects merchant approval, published inventory, paid checkout, delivery and refund reporting', { tag: '@reconciliation' }, async ({ page, browser }) => {
    const administrator = await browser.newContext({ baseURL: origin });
    const api = '/seller-api/v1';
    const address = { line: 'Fixture street', city: 'Test City', state: 'Test Region', postalCode: '100000' };
    const password = randomBytes(24).toString('base64url');
    const seller = page.request;
    const admin = administrator.request;
    const request = async (client: APIRequestContext, method: string, path: string, status: number, data?: object) => {
        const response = await client.fetch(api + path, { method, data, headers: { Origin: origin } });
        const failure = response.status() !== status ? await response.json().catch(() => undefined) : undefined;
        const code = typeof failure?.code === 'string' && /^[A-Z_]+$/.test(failure.code) ? ` ${failure.code}` : '';
        expect(response.status(), `${method} ${path}${code}`).toBe(status);
        return response;
    };
    async function account(client: APIRequestContext, suffix: string, merchantName: string) {
        const email = `commerce-${suffix}@example.test`;
        await request(client, 'POST', '/auth/register', 202, { email, password, name: 'Commerce fixture', merchantName });
        await request(client, 'POST', '/auth/verify', 204, { token: verification });
        await request(client, 'POST', '/auth/login', 204, { email, password });
        const { user, merchants } = await (await request(client, 'GET', '/auth/session', 200)).json();
        return { userId: user.id as string, merchantId: merchants[0].id as string };
    }
    async function webhook(id: string, payload: object) {
        const bytes = JSON.stringify({ account_id: razorpayAccount, ...payload });
        const signature = createHmac('sha256', razorpaySecret).update(bytes).digest('hex');
        const response = await seller.post(api + '/webhooks/razorpay', { data: bytes, headers: {
            'Content-Type': 'application/json', 'X-Razorpay-Signature': signature, 'X-Razorpay-Event-Id': id,
        } });
        expect(response.status(), id).toBe(204);
    }
    try {
        const owner = await account(seller, 'seller', 'Lifecycle fixture shop');
        const reviewer = await account(admin, 'reviewer', 'Lifecycle reviewer workspace');
        await User.updateOne({ _id: reviewer.userId }, { role: 'admin' });
        const merchant = '/merchants/' + owner.merchantId;
        const application = merchant + '/onboarding';
        await request(admin, 'GET', merchant + '/inventory', 404);
        await request(seller, 'PUT', application, 200, { revision: 0, draft: {
            merchantType: 'individual', contactName: 'Fixture owner', contactPhone: '0000000000', legalName: 'Fixture shop',
            pan: 'ZZZZZ0000Z', gstin: null, gstApplies: false, businessAddress: address, pickupAddress: address, warehouseAddress: null,
            bankAccount: '000000000000', ifsc: 'TEST0000000', storeName: 'Lifecycle fixture shop',
        } });
        const pdf = Buffer.from('%PDF-1.4\n% disposable browser fixture\n%%EOF\n').toString('base64');
        await request(seller, 'POST', application + '/documents', 200, { revision: 1, kind: 'tax', mime: 'application/pdf', contents: pdf });
        await request(seller, 'POST', application + '/documents', 200, { revision: 2, kind: 'bank', mime: 'application/pdf', contents: pdf });
        await request(seller, 'POST', application + '/submit', 204, { revision: 3, termsVersion: 'browser-fixture' });
        await request(admin, 'POST', '/admin/onboarding/' + owner.merchantId + '/decision', 204, { revision: 4, status: 'approved' });
        await request(seller, 'PUT', merchant + '/store', 200, { name: 'Lifecycle fixture shop', slug: 'lifecycle-fixture',
            description: 'Disposable test storefront.', shippingPolicy: 'Manual fixture shipping.', returnPolicy: 'Fixture returns accepted.',
            publicEmail: '', accent: '#6840c7', status: 'published', revision: 0 });

        const catalog = merchant + '/products';
        const { id: productId } = await (await request(seller, 'POST', catalog, 201, { name: 'Lifecycle fixture camera', sku: 'LIFECYCLE-CAMERA',
            marketplace: 'DIGITALWORLD', category: 'cameras', description: 'Disposable test listing.', priceMinor: 50000, currency: 'INR',
            brand: 'Fixture brand', specs: [{ name: 'Model', value: 'Camera-01' }, { name: 'Condition', value: 'New' }],
        })).json();
        const item = catalog + '/' + productId;
        const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAJoBfm0AAAAASUVORK5CYII=';
        await request(seller, 'POST', item + '/images', 201, { revision: 1, mime: 'image/png', contents: png });
        const { id: variantId, sku } = await (await request(seller, 'POST', item + '/variants', 201, { code: 'STANDARD',
            priceMinor: 50000, currency: 'INR', barcode: '012345678905' })).json();
        await request(seller, 'POST', item + '/transition', 204, { revision: 3, action: 'submit' });
        await request(admin, 'POST', '/admin/products/' + productId + '/decision', 204, { revision: 4, decision: 'approve' });
        await request(seller, 'POST', item + '/transition', 204, { revision: 5, action: 'publish' });
        const variantLookup = merchant + '/price-comparison/variant?' + new URLSearchParams({ sku, condition: 'new' });
        expect(await (await request(seller, 'GET', variantLookup, 200)).json()).toMatchObject({ identityReady: true, merchantCondition: 'new' });
        await page.goto('/stores/lifecycle-fixture');
        await expect(page.getByRole('heading', { name: 'Lifecycle fixture camera' })).toBeVisible();

        const inventory = merchant + '/inventory';
        const { id: warehouseId } = await (await request(seller, 'POST', inventory + '/warehouses', 201,
            { name: 'Lifecycle warehouse', code: 'LIFECYCLE-WH', address })).json();
        await request(seller, 'POST', inventory + '/adjustments', 204,
            { variantId, warehouseId, key: randomUUID(), action: 'receive', quantity: 5 });
        const providerOrderId = 'order_browserlife001';
        const paymentId = 'pay_browserlife001';
        const externalOrderId = 'LIFECYCLE-BROWSER-01';
        const checkout = { marketplace: 'DIGITALWORLD', externalOrderId, providerOrderId, paymentMethod: 'online',
            recipient: { name: 'Fixture recipient', phone: '0000000000', line: address.line, city: address.city, state: address.state, postalCode: address.postalCode, country: 'IN' },
            lines: [{ variantId, warehouseId, quantity: 2 }] };
        const submit = () => seller.post(api + '/integrations/orders', { data: checkout, headers: { Authorization: 'Bearer ' + storefrontToken } });
        const created = await submit();
        expect(created.status()).toBe(201);
        const { orderIds: [orderId] } = await created.json();
        const integrationHeaders = { Authorization: 'Bearer ' + storefrontToken };
        const entryPoints = await seller.get(api + '/integrations/entry-points');
        expect(entryPoints.status()).toBe(200);
        expect(await entryPoints.json()).toEqual({ version: 1, merchantLogin: origin + '/auth/login', startSelling: origin + '/auth/register' });
        const feed = await seller.get(api + '/integrations/catalog?marketplace=DIGITALWORLD', { headers: integrationHeaders });
        expect(feed.status()).toBe(200);
        expect((await feed.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: productId, storeSlug: 'lifecycle-fixture' })]));
        const variants = await seller.get(api + '/public/stores/lifecycle-fixture/products/' + productId + '/variants');
        expect(variants.status()).toBe(200);
        expect((await variants.json()).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: variantId, available: true, priceMinor: 50000 })]));
        const reference = { marketplace: 'DIGITALWORLD', externalOrderId };
        const snapshotUrl = api + '/integrations/orders/status?' + new URLSearchParams(reference);
        const beforeDelivery = await seller.get(snapshotUrl, { headers: integrationHeaders });
        expect(beforeDelivery.status()).toBe(200);
        const etag = beforeDelivery.headers().etag;
        expect(etag).toBeTruthy();
        const conditionalHeaders = { ...integrationHeaders, 'If-None-Match': etag };
        expect((await seller.get(snapshotUrl, { headers: conditionalHeaders })).status()).toBe(304);
        const rateProduct = (rating: number) => seller.post(api + '/integrations/reviews', {
            headers: integrationHeaders, data: { ...reference, orderId, productId, rating },
        });
        expect((await rateProduct(5)).status()).toBe(409);
        const replay = await submit();
        expect(replay.status()).toBe(200);
        expect(await replay.json()).toMatchObject({ orderIds: [orderId], replay: true });
        const stock = async () => (await request(seller, 'GET', inventory + '?' + new URLSearchParams({ variantId, warehouseId }), 200)).json();
        expect((await stock()).items).toMatchObject([{ available: 3, reserved: 2, sold: 0 }]);
        const orders = merchant + '/orders';
        const order = orders + '/' + orderId;
        await request(admin, 'GET', order, 404);
        const status = async () => (await request(seller, 'GET', order, 200)).json();
        const action = async (value: string) => request(seller, 'POST', orders + '/actions', 204,
            { items: [{ id: orderId, revision: (await status()).revision, action: value }] });
        const createdAt = Math.floor(Date.now() / 1000);
        await webhook('evt_browser_capture', { event: 'payment.captured', payload: { payment: { entity: {
            id: paymentId, order_id: providerOrderId, amount: 100000, currency: 'INR', status: 'captured', created_at: createdAt,
        } } } });
        await action('accept');
        expect((await stock()).items).toMatchObject([{ available: 3, reserved: 0, sold: 2 }]);
        await action('pack');
        const shipments = order + '/shipments';
        const { id: shipmentId } = await (await request(seller, 'POST', shipments, 201, {
            revision: (await status()).revision, warehouseId, courier: 'Fixture courier', trackingNumber: 'BROWSER-LIFECYCLE-01',
        })).json();
        await request(seller, 'POST', shipments + '/' + shipmentId + '/status', 204, { status: 'in-transit', revision: 1 });
        await request(seller, 'POST', shipments + '/' + shipmentId + '/status', 204, { status: 'delivered', revision: 2 });
        expect(await status()).toMatchObject({ payment: 'paid', fulfillment: 'delivered', totalMinor: 100000 });
        const delivered = await seller.get(snapshotUrl, { headers: conditionalHeaders });
        expect(delivered.status()).toBe(200);
        expect(delivered.headers().etag).not.toBe(etag);
        expect(await delivered.json()).toMatchObject({ providerPayment: { status: 'captured', amountMinor: 100000 },
            orders: [{ id: orderId, fulfillment: 'delivered', shipments: [{ status: 'delivered', trackingNumber: 'BROWSER-LIFECYCLE-01' }] }],
        });
        const ratings = await Promise.all([rateProduct(5), rateProduct(5)]);
        expect(ratings.map(response => response.status()).sort()).toEqual([200, 201]);
        expect((await rateProduct(4)).status()).toBe(409);
        expect(await (await seller.get(api + '/public/stores/lifecycle-fixture/products/' + productId + '/reviews')).json())
            .toEqual({ version: 1, count: 1, average: 5 });

        const settlement = '/admin/settlements';
        const { id: policyId } = await (await request(admin, 'POST', settlement + '/policies', 201, { marketplace: 'DIGITALWORLD',
            version: 'browser-lifecycle', marketplaceBps: 500, categoryBps: {}, merchantBps: {}, })).json();
        await request(admin, 'POST', settlement + '/orders/' + orderId, 201, { policyId, transactionFeeMinor: 0, shippingDeductionMinor: 0 });
        await request(seller, 'POST', order + '/return', 201, { amountMinor: 20000, reason: 'Fixture return for reconciliation.' });
        await request(seller, 'POST', order + '/return/review', 204, { decision: 'approve', note: 'Fixture approval' });
        await request(seller, 'POST', order + '/return/review', 204, { decision: 'receive', note: 'Fixture received' });
        const refundId = 'rfnd_browserlife001';
        await webhook('evt_browser_refund', { event: 'refund.processed', payload: { refund: { entity: {
            id: refundId, payment_id: paymentId, amount: 20000, status: 'processed', created_at: createdAt,
        } } } });
        const allocation = '/admin/refunds/' + refundId + '/allocate';
        await request(admin, 'POST', allocation, 201, { orders: [{ orderId, amountMinor: 20000 }] });
        await request(admin, 'POST', allocation, 200, { orders: [{ orderId, amountMinor: 20000 }] });
        const afterRefund = await seller.get(snapshotUrl, { headers: integrationHeaders });
        expect(afterRefund.status()).toBe(200);
        const snapshot = await afterRefund.json();
        expect(snapshot).toMatchObject({ providerPayment: { refundedMinor: 20000 }, orders: [{
            id: orderId, return: { state: 'refunded', allocatedMinor: 20000 },
        }] });
        expect(JSON.stringify(snapshot)).not.toContain('Fixture recipient');
        expect(JSON.stringify(snapshot)).not.toContain('Fixture approval');
        const statement = await (await request(seller, 'GET', merchant + '/settlements', 200)).json();
        expect(statement.items).toHaveLength(2);
        expect(statement.items).toEqual(expect.arrayContaining([
            expect.objectContaining({ kind: 'earning', netMinor: 95000 }), expect.objectContaining({ kind: 'refund-allocation', netMinor: -19000 }),
        ]));
        await page.goto('/dashboard/analytics');
        const totals = page.getByRole('region', { name: 'Currency totals table' });
        const inr = totals.getByRole('row').filter({ hasText: 'INR' });
        await expect(inr).toContainText('760.00');
        await expect(inr).toContainText('200.00');
    } finally { await administrator.close(); }
});
