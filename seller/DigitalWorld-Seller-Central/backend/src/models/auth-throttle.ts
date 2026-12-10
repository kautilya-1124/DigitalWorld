import { Schema, model } from 'mongoose';

const counter = new Schema({
    _id: { type: String, required: true },
    hits: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
}, { versionKey: false });
counter.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthThrottle = model('AuthThrottle', counter);
