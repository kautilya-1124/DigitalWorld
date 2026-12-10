import { FlatCompat } from '@eslint/eslintrc';
import tseslint from 'typescript-eslint';
import { fileURLToPath } from 'node:url';

const compat = new FlatCompat({ baseDirectory: fileURLToPath(new URL('./frontend/', import.meta.url)) });

export default [
    { ignores: ['**/.next*/**', '**/dist/**', '.npm-cache/**', '.test-artifacts/**', '**/next-env.d.ts'] },
    ...tseslint.configs.recommended.map(config => config.files ? config : ({ ...config, files: ['**/*.{ts,tsx}'] })),
    ...compat.extends('next/core-web-vitals', 'next/typescript').map(config => ({
        ...config,
        files: ['frontend/**/*.{ts,tsx}'],
    })),
    { files: ['frontend/**/*.{ts,tsx}'], settings: { next: { rootDir: 'frontend/' } } },
];
