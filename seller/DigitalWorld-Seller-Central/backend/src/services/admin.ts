import type { ClientSession, Types } from 'mongoose';
import { ApiError } from '../middleware/errors.js';
import { AdminSetting } from '../models/admin.js';
import { AuthActivity, type adminAuditEvents } from '../models/identity.js';

export const registrationSetting = 'registration';
export const categorySetting = (marketplace: string, category: string) => `category:${marketplace}:${category}`;
export const conflict = () => new ApiError(409, 'ADMIN_RECORD_CHANGED', 'Reload the latest record before making another change.');
export const isDuplicate = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;

export async function auditAdmin(event: typeof adminAuditEvents[number], actor: Types.ObjectId, requestId: string,
    subject: string, decision: string, session: ClientSession) {
    await AuthActivity.create([{ event, userId: actor, requestId, subject, decision }], { session });
}

export async function settingEnabled(id: string) {
    return !await AdminSetting.exists({ _id: id, enabled: false });
}
