import 'dotenv/config';
import { z } from 'zod';

export const localTermsPath = '/local-onboarding/terms';
export const localTermsVersion = 'local-test-v1';

export function localTermsUrl(config: { NODE_ENV: string; FRONTEND_ORIGIN: string; HOST: string; MONGODB_DB_NAME: string }) {
    const origin = URL.parse(config.FRONTEND_ORIGIN);
    if (config.NODE_ENV === 'development' && config.MONGODB_DB_NAME === 'digitalworld_seller_dev'
        && origin && ['localhost', '127.0.0.1'].includes(origin.hostname)
        && ['localhost', '127.0.0.1'].includes(config.HOST)) {
        return origin.origin + '/seller-api' + localTermsPath;
    }
}

const schema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    HOST: z.string().min(1).default('127.0.0.1'),
    FRONTEND_ORIGIN: z.string().refine(value => {
        const url = URL.parse(value);
        return url && ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    }).default('http://localhost:3000'),
    FIREBASE_PROJECT_ID: z.string().regex(/^(?:[a-z][a-z0-9-]{3,46})?$/).default(''),
    MONGODB_URI: z.string().regex(/^(?:mongodb(?:\+srv)?:\/\/\S+)?$/).default(''),
    MONGODB_DB_NAME: z.string().regex(/^[a-zA-Z0-9_-]{1,63}$/).default('digitalworld_seller_dev'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    AUTH_THROTTLE_STORE: z.enum(['memory', 'mongo']).default('memory'),
    AUTH_THROTTLE_KEY: z.string().regex(/^(?:[a-f\d]{64})?$/i).default(''),
    SMTP_URL: z.string().refine(value => {
        if (!value) return true;
        const url = URL.parse(value);
        return url && ['smtp:', 'smtps:'].includes(url.protocol) && Boolean(url.hostname)
            && ['', '/'].includes(url.pathname) && !url.search && !url.hash;
    }).default(''),
    SMTP_FROM: z.union([z.email(), z.literal('')]).default(''),
    KYC_ENCRYPTION_KEY: z.string().regex(/^(?:[a-f\d]{64})?$/i).default(''),
    KYC_TERMS_URL: z.string().default(''),
    KYC_TERMS_VERSION: z.string().regex(/^[a-zA-Z0-9_.-]{0,64}$/).default(''),
    INVENTORY_EXPIRY_WORKER: z.enum(['true', 'false']).default('false'),
    ORDERS_ENCRYPTION_KEY: z.string().regex(/^(?:[a-f\d]{64})?$/i).default(''),
    STOREFRONT_INTEGRATION_TOKEN: z.string().regex(/^(?:[A-Za-z0-9_-]{43,128})?$/).default(''),
    RAZORPAY_ACCOUNT_ID: z.string().regex(/^(?:acc_[A-Za-z0-9]{6,64})?$/).default(''),
    RAZORPAY_WEBHOOK_SECRET: z.union([z.string().min(16).max(256), z.literal('')]).default(''),
}).superRefine((config, context) => {
    if (config.AUTH_THROTTLE_STORE === 'mongo' && !config.AUTH_THROTTLE_KEY) context.addIssue({ code: 'custom', path: ['AUTH_THROTTLE_KEY'] });
    if (Boolean(config.SMTP_URL) !== Boolean(config.SMTP_FROM)) {
        context.addIssue({ code: 'custom', path: ['SMTP_URL', 'SMTP_FROM'] });
    }
    const onboarding = [config.KYC_ENCRYPTION_KEY, config.KYC_TERMS_URL, config.KYC_TERMS_VERSION];
    if (onboarding.some(Boolean) && !onboarding.every(Boolean)) {
        context.addIssue({ code: 'custom', path: ['KYC_ENCRYPTION_KEY', 'KYC_TERMS_URL', 'KYC_TERMS_VERSION'] });
    }
    const localTerms = config.KYC_TERMS_URL === localTermsUrl(config) && config.KYC_TERMS_VERSION === localTermsVersion;
    if (config.KYC_TERMS_URL && URL.parse(config.KYC_TERMS_URL)?.protocol !== 'https:' && !localTerms) {
        context.addIssue({ code: 'custom', path: ['KYC_TERMS_URL'] });
    }
    if (config.STOREFRONT_INTEGRATION_TOKEN && !config.ORDERS_ENCRYPTION_KEY) {
        context.addIssue({ code: 'custom', path: ['ORDERS_ENCRYPTION_KEY'] });
    }
    if (Boolean(config.RAZORPAY_ACCOUNT_ID) !== Boolean(config.RAZORPAY_WEBHOOK_SECRET)) {
        context.addIssue({ code: 'custom', path: ['RAZORPAY_ACCOUNT_ID', 'RAZORPAY_WEBHOOK_SECRET'] });
    }
    if (config.NODE_ENV !== 'production') return;
    for (const [key, valid] of [
        ['MONGODB_URI', Boolean(config.MONGODB_URI)],
        ['MONGODB_DB_NAME', config.MONGODB_DB_NAME !== 'digitalworld_seller_dev'],
        ['FRONTEND_ORIGIN', config.FRONTEND_ORIGIN.startsWith('https://')],
    ] as const) {
        if (!valid) context.addIssue({ code: 'custom', path: [key] });
    }
});

export type Env = z.infer<typeof schema>;
export class ConfigurationError extends Error {}

export function parseEnv(values: NodeJS.ProcessEnv): Env {
    const result = schema.safeParse(values);
    if (!result.success) {
        const keys = [...new Set(result.error.issues.map(issue => issue.path.join('.')))];
        throw new ConfigurationError('Invalid backend configuration keys: ' + keys.join(', '));
    }
    return result.data;
}
