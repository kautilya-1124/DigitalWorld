import { Types } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { OrderConversation, OrderMessage } from '../models/messages.js';
import type { PublishMerchantEvent } from './events.js';
import { retryUnique } from './inventory.js';
import { privateOnboardingStorage } from './onboarding.js';

export const messageInput = z.object({ clientId: z.uuid(), body: z.string().trim().min(1).max(4000) }).strict();
type OrderScope = { _id: Types.ObjectId; merchantId: Types.ObjectId; externalOrderId: string; marketplace: string };
const context = (orderId: Types.ObjectId, messageId: Types.ObjectId) => 'order-message:' + orderId + ':' + messageId;
export const unread = (thread: { buyerSequence: number; readThrough: number }) => thread.buyerSequence > thread.readThrough;

export function orderMessages(key: Buffer, publish: PublishMerchantEvent) {
    const storage = privateOnboardingStorage(key);

    async function list(orderId: Types.ObjectId, before?: number) {
        const rows = await OrderMessage.find({ orderId, ...(before && { sequence: { $lt: before } }) })
            .select('side sequence createdAt ciphertext').sort({ sequence: -1 }).limit(31).lean();
        return {
            items: rows.slice(0, 30).reverse().map(row => ({
                id: row._id, side: row.side, sequence: row.sequence, createdAt: row.createdAt,
                body: z.string().parse(storage.open(context(orderId, row._id), row.ciphertext)),
            })),
            next: rows.length > 30 ? rows[29].sequence : null,
        };
    }

    async function post(order: OrderScope, side: 'buyer' | 'merchant', input: z.infer<typeof messageInput>, actorId?: Types.ObjectId) {
        return retryUnique(async session => {
            const existing = await OrderMessage.findOne({ orderId: order._id, side, clientId: input.clientId })
                .select('ciphertext').session(session).lean();
            if (existing) {
                if (storage.open(context(order._id, existing._id), existing.ciphertext) !== input.body) {
                    throw new ApiError(409, 'MESSAGE_CONFLICT', 'This message ID was already used for different text.');
                }
                return { id: existing._id, replay: true };
            }
            const id = new Types.ObjectId();
            const thread = await OrderConversation.findOneAndUpdate({ _id: order._id }, {
                $setOnInsert: { merchantId: order.merchantId, externalOrderId: order.externalOrderId, marketplace: order.marketplace },
                $inc: { sequence: 1 },
            }, { upsert: true, new: true, session }).orFail();
            await OrderMessage.create([{
                _id: id, orderId: order._id, side, actorId, clientId: input.clientId,
                sequence: thread.sequence, ciphertext: storage.seal(context(order._id, id), input.body),
            }], { session });
            if (side === 'buyer') {
                await OrderConversation.updateOne({ _id: order._id }, { $set: { buyerSequence: thread.sequence } }, { session, timestamps: false });
                await publish(order.merchantId, 'message.received', order._id, session);
            }
            return { id, replay: false };
        });
    }
    return { list, post };
}
