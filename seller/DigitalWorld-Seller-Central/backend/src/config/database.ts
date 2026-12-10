import mongoose from 'mongoose';
import type { Env } from './env.js';

export const isDatabaseReady = () => mongoose.connection.readyState === 1;

export function connectDatabase(env: Env) {
    return mongoose.connect(env.MONGODB_URI, {
        dbName: env.MONGODB_DB_NAME,
        serverSelectionTimeoutMS: 10_000,
        waitQueueTimeoutMS: 5000,
        autoIndex: false,
        autoCreate: false,
        bufferCommands: false,
    });
}
