import mongoose from 'mongoose';
import { z } from 'zod';
import { connectDatabase } from '../config/database.js';
import { parseEnv } from '../config/env.js';
import { hasIndexes, User } from '../models/identity.js';
import { recordActivity } from '../services/identity.js';
import { randomUUID } from 'node:crypto';

try {
    if (!process.argv.includes('--apply')) throw new Error('Explicit apply required');
    const accountId = z.string().regex(/^[a-f\d]{24}$/i).parse(process.env.SELLER_ADMIN_USER_ID);
    const env = parseEnv(process.env);
    if (!env.MONGODB_URI) throw new Error('Missing database configuration');
    await connectDatabase(env);
    if (!await hasIndexes()) throw new Error('Identity indexes unavailable');
    await mongoose.connection.transaction(async session => {
        const user = await User.findOneAndUpdate({ _id: accountId, verifiedAt: { $exists: true } },
            { $set: { role: 'admin' }, $inc: { credentialVersion: 1 } }, { session });
        if (!user) throw new Error('Verified account required');
        await recordActivity('administrator_granted', randomUUID(), user._id, session);
    });
    console.log(JSON.stringify({ administratorGranted: true, database: mongoose.connection.name }));
} catch (error) {
    console.error(JSON.stringify({ administratorGranted: false, category: error instanceof Error ? error.name : 'UnknownError' }));
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
