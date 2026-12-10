import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { parseEnv } from '../config/env.js';

try {
    const env = parseEnv(process.env);
    if (!env.MONGODB_URI) throw new Error('MongoDB URI missing');
    await connectDatabase(env);
    const db = mongoose.connection.db;
    if (!db) throw new Error('Database handle unavailable');
    await db.command({ ping: 1 });
    console.log(JSON.stringify({ connected: true, database: db.databaseName }));
} catch (error) {
    const category = error instanceof Error ? error.name : 'UnknownError';
    const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'number' ? error.code : undefined;
    console.error(JSON.stringify({ connected: false, category, code }));
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
