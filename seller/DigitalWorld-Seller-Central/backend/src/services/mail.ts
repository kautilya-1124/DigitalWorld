import nodemailer from 'nodemailer';
import type { Env } from '../config/env.js';

export type MailPurpose = 'verify' | 'reset' | 'staff';
export type AuthMail = (email: string, purpose: MailPurpose, token: string) => Promise<void>;

export function createAuthMail(env: Env): AuthMail | undefined {
    const { SMTP_URL, SMTP_FROM, FRONTEND_ORIGIN } = env;
    if (!SMTP_URL || !SMTP_FROM) return;
    const url = new URL(SMTP_URL);
    const secure = url.protocol === 'smtps:';
    const transport = nodemailer.createTransport({
        host: url.hostname,
        port: url.port ? Number(url.port) : secure ? 465 : 587,
        secure,
        requireTLS: !secure,
        ...(url.username && { auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } }),
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 10_000,
    });
    return async (to, purpose, token) => {
        const link = new URL('/auth/' + purpose, FRONTEND_ORIGIN);
        link.hash = new URLSearchParams({ token }).toString();
        await transport.sendMail({
            from: SMTP_FROM,
            to,
            subject: purpose === 'verify' ? 'Verify your Seller Central email'
                : purpose === 'reset' ? 'Reset your Seller Central password' : 'Accept your Seller Central staff invitation',
            text: 'Open this single-use link to continue: ' + link.href + '\nIf you did not request this email, you can ignore it.',
        });
    };
}
