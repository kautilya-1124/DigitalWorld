import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';

const text = z.string().trim().min(2).max(160);
const address = z.object({
    line: text, city: text, state: text, postalCode: z.string().regex(/^\d{6}$/),
}).strict();
export const draftFields = z.object({
    merchantType: z.enum(['individual', 'proprietorship', 'partnership', 'company']),
    contactName: text,
    contactPhone: z.string().regex(/^\+?[\d -]{8,20}$/),
    legalName: text,
    pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/),
    gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[\dA-Z]$/).nullable(),
    gstApplies: z.boolean(),
    businessAddress: address,
    pickupAddress: address,
    warehouseAddress: address.nullable(),
    bankAccount: z.string().regex(/^\d{6,18}$/),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z\d]{6}$/),
    storeName: text,
}).strict();

const draftText = z.string().trim().max(160);
const draftAddress = z.object({ line: draftText, city: draftText, state: draftText, postalCode: z.string().max(6) }).strict().partial();
export const draftInput = draftFields.extend({
    contactName: draftText,
    contactPhone: z.string().trim().max(20),
    legalName: draftText,
    pan: z.string().trim().toUpperCase().max(10),
    gstin: z.string().trim().toUpperCase().max(15).nullable(),
    businessAddress: draftAddress,
    pickupAddress: draftAddress,
    warehouseAddress: draftAddress.nullable(),
    bankAccount: z.string().max(18),
    ifsc: z.string().trim().toUpperCase().max(11),
    storeName: draftText,
}).partial();
export const completeDraft = draftFields.superRefine((data, context) => {
    if (data.gstApplies && !data.gstin) context.addIssue({ code: 'custom', path: ['gstin'] });
    if (data.gstin && data.gstin.slice(2, 12) !== data.pan) context.addIssue({ code: 'custom', path: ['gstin'] });
});

export const docKind = z.enum(['tax', 'business', 'bank']);
export const maxDocumentBytes = 512 * 1024;
export const uploadInput = z.object({
    revision: z.number().int().nonnegative(),
    kind: docKind,
    mime: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
    contents: z.string().max(Math.ceil(maxDocumentBytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
}).strict();

const allowedDimensions = (width: number, height: number) => width > 0 && height > 0 && width <= 4096 && height <= 4096;
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');

function validPng(bytes: Buffer) {
    if (bytes.length < 45 || !bytes.subarray(0, 8).equals(pngSignature) || bytes.readUInt32BE(8) !== 13 ||
        bytes.toString('ascii', 12, 16) !== 'IHDR' || !allowedDimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20))) return false;
    let imageData = false;
    for (let position = 8; position + 12 <= bytes.length;) {
        const length = bytes.readUInt32BE(position);
        const type = bytes.toString('ascii', position + 4, position + 8);
        const next = position + length + 12;
        if (next > bytes.length || !/^[A-Za-z]{4}$/.test(type) || (position !== 8 && type === 'IHDR')) return false;
        if (type === 'IEND') return length === 0 && imageData && next === bytes.length;
        if (type === 'IDAT' && length > 0) imageData = true;
        position = next;
    }
    return false;
}

function validJpeg(bytes: Buffer) {
    if (bytes.length < 12 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
    let frame = false;
    let position = 2;
    while (position + 4 <= bytes.length) {
        if (bytes[position++] !== 0xff) return false;
        while (bytes[position] === 0xff) position++;
        const marker = bytes[position++];
        if (position + 2 > bytes.length || marker === 0x00 || marker === 0xd8 || marker === 0xd9) return false;
        const length = bytes.readUInt16BE(position);
        if (length < 2 || position + length > bytes.length - 2) return false;
        if (marker === 0xda) return frame && length >= 6;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            if (length < 8 || !allowedDimensions(bytes.readUInt16BE(position + 5), bytes.readUInt16BE(position + 3))) return false;
            frame = true;
        }
        position += length;
    }
    return false;
}

export function documentBytes(input: z.infer<typeof uploadInput>) {
    const bytes = Buffer.from(input.contents, 'base64');
    const invalid = () => new ApiError(400, 'INVALID_DOCUMENT', 'Upload a valid PDF or a JPEG/PNG up to 4096 × 4096 pixels and 512 KiB.');
    if (!bytes.length || bytes.length > maxDocumentBytes || bytes.toString('base64') !== input.contents) throw invalid();
    const matches = input.mime === 'application/pdf'
        ? /^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString('ascii')) && bytes.subarray(-1024).toString('ascii').trimEnd().endsWith('%%EOF')
        : input.mime === 'image/png' ? validPng(bytes) : validJpeg(bytes);
    if (!matches) throw invalid();
    return bytes;
}

export function privateOnboardingStorage(key: Buffer) {
    return {
        seal(context: string, value: unknown) {
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', key, iv);
            cipher.setAAD(Buffer.from(context));
            const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
            return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
        },
        open(context: string, value: string): unknown {
            const bytes = Buffer.from(value, 'base64');
            const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
            decipher.setAAD(Buffer.from(context));
            decipher.setAuthTag(bytes.subarray(12, 28));
            return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
        },
    };
}
