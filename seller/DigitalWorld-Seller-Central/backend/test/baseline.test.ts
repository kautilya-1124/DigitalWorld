import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { localTermsPath, localTermsVersion, parseEnv } from '../src/config/env.js';
import { documentBytes } from '../src/services/onboarding.js';

const config = parseEnv({ NODE_ENV: 'test' });

describe('seller API baseline', () => {
    it('preserves health and distinguishes liveness from readiness', async () => {
        let ready = false;
        const app = request(createApp(config, () => ready));
        await app.get('/api/health').expect(200, { ok: true, service: 'seller-central', database: 'disconnected' });
        await app.get('/api/health/live').expect(200, { ok: true });
        await app.get('/api/health/ready').expect(503, { ok: false });
        ready = true;
        await app.get('/api/health/ready').expect(200, { ok: true });
    });

    it('returns consistent JSON errors without exposing the submitted body', async () => {
        const app = request(createApp(config, () => false));
        const response = await app.post('/api/missing').type('json').send('{"private":"secret"').expect(400);
        expect(response.body.code).toBe('INVALID_JSON');
        expect(response.body.requestId).toBe(response.headers['x-request-id']);
        expect(response.text).not.toContain('secret');
        const missing = await app.get('/api/missing').expect(404);
        expect(missing.body.code).toBe('NOT_FOUND');
    });

    it('rejects unsafe production defaults without including configuration values', () => {
        expect(() => parseEnv({ NODE_ENV: 'production', MONGODB_URI: 'secret-value' })).toThrow(/MONGODB_URI/);
        expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/MONGODB_DB_NAME/);
        expect(() => parseEnv({ FRONTEND_ORIGIN: 'http://localhost:3000/path' })).toThrow(/FRONTEND_ORIGIN/);
        expect(() => parseEnv({ AUTH_THROTTLE_STORE: 'mongo' })).toThrow(/AUTH_THROTTLE_KEY/);
    });

    it('serves local onboarding terms only for loopback development on the seller dev database', async () => {
        const options = {
            NODE_ENV: 'development',
            KYC_ENCRYPTION_KEY: 'a'.repeat(64),
            KYC_TERMS_URL: 'http://localhost:3000/seller-api' + localTermsPath,
            KYC_TERMS_VERSION: localTermsVersion,
        };
        const local = parseEnv(options);
        await request(createApp(local, () => true)).get('/api' + localTermsPath).expect(200, /local-test-v1/);
        await request(createApp(config, () => true)).get('/api' + localTermsPath).expect(404);
        expect(() => parseEnv({ ...options, NODE_ENV: 'production' })).toThrow(/KYC_TERMS_URL/);
        expect(() => parseEnv({ ...options, MONGODB_DB_NAME: 'another_database' })).toThrow(/KYC_TERMS_URL/);
        expect(() => parseEnv({ ...options, HOST: '0.0.0.0' })).toThrow(/KYC_TERMS_URL/);
        expect(() => parseEnv({ ...options, KYC_TERMS_URL: 'http://localhost:3000/other' })).toThrow(/KYC_TERMS_URL/);
    });

    it('limits credentialed CORS and keeps API errors private', async () => {
        const app = request(createApp(config, () => true));
        await app.get('/api/health').set('Origin', config.FRONTEND_ORIGIN)
            .expect('Access-Control-Allow-Origin', config.FRONTEND_ORIGIN).expect('Access-Control-Allow-Credentials', 'true');
        const foreign = await app.get('/api/health').set('Origin', 'https://unrelated.example.test').expect(200);
        expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
        const error = await app.post('/api/missing').type('json').set('Content-Encoding', 'gzip').send('{}').expect(415);
        expect(error.body.code).toBe('UNSUPPORTED_ENCODING');
        expect(error.headers['cache-control']).toBe('private, no-store');
        expect(error.headers['x-content-type-options']).toBe('nosniff');
    });

    it('rejects oversized dimensions and incomplete image structures', () => {
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAJoBfm0AAAAASUVORK5CYII=', 'base64');
        const input = { revision: 0, kind: 'business' as const, mime: 'image/png' as const };
        expect(documentBytes({ ...input, contents: png.toString('base64') })).toEqual(png);
        const invalid = Buffer.from(png);
        invalid.writeUInt32BE(4097, 16);
        expect(() => documentBytes({ ...input, contents: invalid.toString('base64') })).toThrow(/4096/);
        expect(() => documentBytes({ ...input, contents: png.subarray(0, -1).toString('base64') })).toThrow(/valid/);
        const jpegWithoutFrame = Buffer.from('ffd8ffe00002ffd9', 'hex');
        expect(() => documentBytes({ ...input, mime: 'image/jpeg', contents: jpegWithoutFrame.toString('base64') })).toThrow(/valid/);
    });
});
