import { Schema, model } from 'mongoose';

const thread = new Schema({
    _id: { type: Schema.Types.ObjectId, required: true },
    merchantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    externalOrderId: { type: String, required: true, immutable: true },
    marketplace: { type: String, required: true, immutable: true },
    sequence: { type: Number, required: true },
    buyerSequence: { type: Number, required: true, default: 0 },
    readThrough: { type: Number, required: true, default: 0 },
}, { timestamps: true, versionKey: false });
thread.index({ merchantId: 1, updatedAt: -1, _id: -1 });

const message = new Schema({
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    side: { type: String, enum: ['buyer', 'merchant'], required: true, immutable: true },
    actorId: { type: Schema.Types.ObjectId, immutable: true },
    sequence: { type: Number, required: true, immutable: true },
    clientId: { type: String, required: true, immutable: true },
    ciphertext: { type: String, required: true, select: false, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });
message.index({ orderId: 1, sequence: -1 }, { unique: true });
message.index({ orderId: 1, side: 1, clientId: 1 }, { unique: true });

export const OrderConversation = model('OrderConversation', thread);
export const OrderMessage = model('OrderMessage', message);
export const messageModels = [OrderConversation, OrderMessage] as const;
