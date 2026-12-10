import type { ClientSession, Types } from 'mongoose';
import { MerchantEvent, type MerchantEventType } from '../models/events.js';

type EventSubject = string | Types.ObjectId;
export type PublishMerchantEvent = (merchantId: Types.ObjectId, type: MerchantEventType, subjectId: EventSubject, session: ClientSession) => Promise<void>;

export function eventPublisher(ready: () => boolean): PublishMerchantEvent {
    return async (merchantId, type, subjectId, session) => {
        if (ready()) await MerchantEvent.create([{ merchantId, type, subjectId }], { session });
    };
}

export function eventMessage(event: {
    _id: Types.ObjectId; type: string; subjectId: Types.ObjectId; merchantId: Types.ObjectId; version: number; createdAt: Date;
}) {
    return {
        id: event._id.toString(), merchantId: event.merchantId.toString(), type: event.type,
        subjectId: event.subjectId.toString(), createdAt: event.createdAt.toISOString(), version: event.version,
    };
}
