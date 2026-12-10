// cSpell:words Decart OpenWear tryon VTON
import priceRoutes from './price-routes.js';
import galleryRoutes from './gallery-routes.js';
import mongoose from 'mongoose';
import authRoutes from './auth-routes.js';
import commerceRoutes from './commerce-routes.js';
import adminRoutes from './admin-routes.js';
import catalogRoutes from './catalog-routes.js';
import { WebSocketServer, WebSocket } from 'ws';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const allowedOrigins = new Set((process.env.FRONTEND_ORIGIN || 'http://localhost:5173').split(',').map(value => value.trim()).filter(Boolean));
if (process.env.NODE_ENV !== 'production') {
    for (let port = 5173; port <= 5180; port++) {
        allowedOrigins.add(`http://localhost:${port}`);
        allowedOrigins.add(`http://127.0.0.1:${port}`);
    }
}
app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)) }));
app.use(rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many requests. Try again shortly.' } }));
const expensiveLimit = rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'AI request limit reached. Wait a minute.' } });
const authLimit = rateLimit({ windowMs: 15 * 60_000, limit: 15, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many authentication attempts.' } });
app.use('/api/account', authLimit);
app.use('/api/account', authRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/commerce', commerceRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/prices', priceRoutes);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 2 }, fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) });
app.get('/api/health', (_req, res) => res.json({ ok: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable' }));
app.get('/api/ready', (_req, res) => res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({ ready: mongoose.connection.readyState === 1 }));
app.post('/api/tryon', expensiveLimit, upload.fields([{ name: 'person', maxCount: 1 }, { name: 'garment', maxCount: 1 }]), async(req, res) => {
    const person = req.files ?.person ?.[0],
        garment = req.files ?.garment ?.[0];
    if (!person || !garment) return res.status(400).json({ error: 'Upload a person and garment image (JPEG/PNG/WebP).' });
    if (!process.env.VTON_SERVICE_URL) return res.status(503).json({ error: 'AI service is not configured. Set VTON_SERVICE_URL and start the GPU worker.' });
    const category = req.body.category;
    if (!['tops', 'bottoms', 'one-pieces'].includes(category)) return res.status(400).json({ error: 'Invalid garment category.' });
    const form = new FormData();
    form.append('person', new Blob([person.buffer], { type: person.mimetype }), 'person.png');
    form.append('garment', new Blob([garment.buffer], { type: garment.mimetype }), 'garment.png');
    form.append('category', category);
    try {
        const response = await fetch(new URL('/tryon', process.env.VTON_SERVICE_URL), { method: 'POST', body: form, signal: AbortSignal.timeout(180000) });
        if (!response.ok) { const details = await response.json().catch(() => ({})); return res.status(502).json({ error: details.error || 'AI inference failed.' }); }
        res.type('png');
        res.send(Buffer.from(await response.arrayBuffer()));
    } catch (e) { res.status(502).json({ error: 'Could not reach the virtual try-on worker.' }); }
});
// Server-side Decart Lucy VTON video job. The permanent key never leaves this server.
const videoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024, files: 2 },
    fileFilter: (_req, file, cb) => {
        const allowed = file.fieldname === 'video' ? ['video/mp4', 'video/webm'] : ['image/jpeg', 'image/png', 'image/webp'];
        cb(null, allowed.includes(file.mimetype));
    }
});
app.post('/api/decart/video-tryon', expensiveLimit, videoUpload.fields([{ name: 'video', maxCount: 1 }, { name: 'garment', maxCount: 1 }]), async(req, res) => {
    if (!process.env.DECART_API_KEY) return res.status(503).json({ error: 'Decart is not configured. Add DECART_API_KEY to server/.env.' });
    const video = req.files ?.video ?.[0],
        garment = req.files ?.garment ?.[0];
    if (!video || !garment) return res.status(400).json({ error: 'Provide a valid MP4/WebM video and JPEG/PNG/WebP garment image.' });
    if (garment.size > 8 * 1024 * 1024) return res.status(413).json({ error: 'Garment image must be 8 MB or smaller.' });
    const prompt = typeof req.body.prompt === 'string' ? req.body.prompt.slice(0, 500) : '';
    const form = new FormData();
    form.append('data', new Blob([video.buffer], { type: video.mimetype }), video.originalname);
    form.append('reference_image', new Blob([garment.buffer], { type: garment.mimetype }), garment.originalname);
    form.append('prompt', prompt);
    try {
        const upstream = await fetch(`https://api.decart.ai/v1/jobs/${encodeURIComponent(process.env.DECART_BATCH_MODEL || 'lucy-vton-3.6')}`, { method: 'POST', headers: { 'x-api-key': process.env.DECART_API_KEY }, body: form, signal: AbortSignal.timeout(120000) });
        const body = await upstream.json().catch(() => ({ error: 'Unexpected response from Decart' }));
        if (!upstream.ok) return res.status(upstream.status >= 500 ? 502 : upstream.status).json({ error: 'Decart rejected the job', details: body });
        return res.json(body);
    } catch { return res.status(502).json({ error: 'Could not submit the job to Decart. Check connectivity and account access.' }); }
});
// Queue status and result endpoints. Never forward Decart credentials to the browser.
const validJobId = id => /^[a-zA-Z0-9_-]{8,128}$/.test(id);
app.get('/api/decart/jobs/:jobId', async(req, res) => {
    if (!process.env.DECART_API_KEY) return res.status(503).json({ error: 'Decart API key is not configured.' });
    const { jobId } = req.params;
    if (!validJobId(jobId)) return res.status(400).json({ error: 'Invalid job ID.' });
    try {
        const response = await fetch(`https://api.decart.ai/v1/jobs/${encodeURIComponent(jobId)}`, { headers: { 'x-api-key': process.env.DECART_API_KEY }, signal: AbortSignal.timeout(15000) });
        const data = await response.json().catch(() => ({ error: 'Unexpected response from Decart' }));
        return res.status(response.ok ? 200 : response.status >= 500 ? 502 : response.status).json(response.ok ? data : { error: 'Could not retrieve job status.', details: data });
    } catch { return res.status(502).json({ error: 'Decart job status request failed.' }); }
});
app.get('/api/decart/jobs/:jobId/content', async(req, res) => {
    if (!process.env.DECART_API_KEY) return res.status(503).json({ error: 'Decart API key is not configured.' });
    const { jobId } = req.params;
    if (!validJobId(jobId)) return res.status(400).json({ error: 'Invalid job ID.' });
    try {
        const response = await fetch(`https://api.decart.ai/v1/jobs/${encodeURIComponent(jobId)}/content`, { headers: { 'x-api-key': process.env.DECART_API_KEY }, signal: AbortSignal.timeout(90000) });
        if (!response.ok) return res.status(response.status >= 500 ? 502 : response.status).json({ error: 'Video not available. Check job status first.' });
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.startsWith('video/')) return res.status(502).json({ error: 'Decart returned a non-video response; check job status.' });
        res.set('Content-Type', contentType);
        res.set('Cache-Control', 'no-store');
        res.set('Content-Disposition', `inline; filename="openwear-${jobId}.mp4"`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > 100 * 1024 * 1024) return res.status(502).json({ error: 'Video exceeds the 100 MB proxy limit.' });
        return res.send(bytes);
    } catch { return res.status(502).json({ error: 'Failed to download Decart video.' }); }
});
// Decart live video requires short-lived session credentials from Decart's supported auth flow.
// Do NOT return a permanent API key or place it in VITE_* variables.
app.get('/api/decart/status', (_req, res) => res.json({ configured: !!process.env.DECART_API_KEY, liveEnabled: !!process.env.DECART_API_KEY, enabled: !!process.env.DECART_API_KEY, message: 'Live signaling is proxied by the backend. Decart access and credits required.' }));
app.use((error, _req, res, _next) => {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'Upload exceeds the allowed file size.' : 'Invalid request or upload.';
    res.status(status).json({ error: message });
});
import http from 'node:http';
const httpServer = http.createServer(app);
httpServer.listen(Number(process.env.PORT || 4000), '0.0.0.0', () => console.log('OpenWear API listening'));
if (!process.env.MONGODB_URI || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    console.error('Set MONGODB_URI and JWT_SECRET (32+ chars) in server/.env');
} else {
    mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 }).then(() => {
        console.log('MongoDB connected');
    }).catch(e => {
        console.error('MongoDB connection failed:', e.message);
    });
}
// Phase 8: server-side WebSocket signaling relay. Permanent API key never enters browser.
const liveWss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
const liveSessions = new Set();
httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const origin = req.headers.origin || '';
    if (url.pathname !== '/api/decart/live' || !allowedOrigins.has(origin) || !process.env.DECART_API_KEY || liveSessions.size >= 2) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
    }
    liveWss.handleUpgrade(req, socket, head, client => liveWss.emit('connection', client));
});
liveWss.on('connection', client => {
    liveSessions.add(client);
    // This URL is based on Decart's published direct WebSocket/WebRTC example.
    const upstream = new WebSocket(`wss://api3.decart.ai/v1/stream?api_key=${encodeURIComponent(process.env.DECART_API_KEY)}&model=lucy-2.1`, { handshakeTimeout: 15000 });
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        liveSessions.delete(client);
        if (client.readyState === WebSocket.OPEN) client.close();
        if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close();
    };
    const timer = setTimeout(close, 5 * 60 * 1000);
    upstream.on('open', () => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: 'ready' })); });
    client.on('message', raw => {
        if (upstream.readyState !== WebSocket.OPEN) return;
        try {
            const message = JSON.parse(raw.toString());
            if (!['offer', 'ice-candidate', 'prompt'].includes(message.type)) return;
            upstream.send(JSON.stringify(message));
        } catch { /* invalid payload */ }
    });
    upstream.on('message', raw => { if (client.readyState === WebSocket.OPEN) client.send(raw.toString()); });
    upstream.on('error', () => {
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: 'error', message: 'Decart connection failed. Check account access and credits.' }));
        close();
    });
    client.on('close', () => {
        clearTimeout(timer);
        close();
    });
    upstream.on('close', () => {
        clearTimeout(timer);
        close();
    });
});