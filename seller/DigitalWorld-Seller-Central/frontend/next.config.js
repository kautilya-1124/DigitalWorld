const path = require('node:path');
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');
const apiOrigin = process.env.SELLER_API_ORIGIN || (process.env.NEXT_PUBLIC_API_URL === 'http://localhost:5000'
    ? 'http://127.0.0.1:5000' : process.env.NEXT_PUBLIC_API_URL) || 'http://127.0.0.1:5000';
const apiUrl = URL.parse(apiOrigin);
const isolatedBuild = process.env.SELLER_NEXT_BUILD_DIR;
if (isolatedBuild && !/^\.next-[a-z0-9-]+$/.test(isolatedBuild)) throw new Error('Invalid isolated Next.js build directory');
if (!apiUrl || apiUrl.origin !== apiOrigin || !['http:', 'https:'].includes(apiUrl.protocol)) {
    throw new Error('SELLER_API_ORIGIN must be an HTTP(S) origin without a trailing slash');
}

module.exports = phase => ({
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next' : isolatedBuild || '.next-production',
    outputFileTracingRoot: path.resolve(__dirname, '..'),
    eslint: { ignoreDuringBuilds: true },
    experimental: { cpus: 1, webpackMemoryOptimizations: true },
    poweredByHeader: false,
    images: { unoptimized: true },
    async headers() {
        return [{ source: '/:path*', headers: [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
        ] }];
    },
    async rewrites() {
        return [
            { source: '/seller-api/:path*', destination: apiOrigin + '/api/:path*' },
            // The browser uses Next's canonical path while Engine.IO matches the upstream slash.
            { source: '/seller-socket', destination: apiOrigin + '/seller-socket/' },
        ];
    },
});
