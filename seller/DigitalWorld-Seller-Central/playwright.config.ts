import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:3100';
const apiPort = Number(process.env.SELLER_E2E_API_PORT ?? 5000);
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) throw new Error('Invalid browser fixture port');

export default defineConfig({
    testDir: './e2e',
    workers: 1,
    outputDir: '.test-artifacts/playwright',
    timeout: 90_000,
    use: {
        baseURL: origin,
        browserName: 'chromium',
        launchOptions: {
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
            args: ['--disable-gpu', '--renderer-process-limit=1'],
        },
    },
    webServer: {
        command: 'node node_modules/next/dist/bin/next start frontend -H 127.0.0.1 -p 3100',
        url: origin + '/auth/login',
        reuseExistingServer: false,
        env: { NEXT_TELEMETRY_DISABLED: '1', SELLER_API_ORIGIN: 'http://127.0.0.1:' + apiPort },
    },
});
