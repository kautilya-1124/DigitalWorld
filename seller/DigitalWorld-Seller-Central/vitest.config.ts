import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['backend/test/**/*.test.ts', 'frontend/test/**/*.test.ts'],
        hookTimeout: 240_000,
        testTimeout: 20_000,
        maxWorkers: 1,
    },
});
