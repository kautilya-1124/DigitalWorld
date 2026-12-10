import mongoose, { type ClientSession, type Types } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { digest } from '../middleware/identity.js';
import { Adjustment, Balance, Reservation, Variant, Warehouse } from '../models/inventory.js';
import { Product } from '../models/product.js';
import { objectId } from './catalog.js';
import type { PublishMerchantEvent } from './events.js';

const maxStock = 1_000_000_000;
export const stockAction = z.enum(['receive', 'remove', 'damage', 'repair', 'threshold']);
export const stockInstruction = z.object({
    variantId: objectId, warehouseId: objectId, key: z.string().uuid(),
    action: stockAction, quantity: z.number().int().min(0).max(1_000_000), note: z.string().trim().max(250).default(''),
}).strict().refine(data => data.action === 'threshold' || data.quantity > 0);
type Instruction = z.infer<typeof stockInstruction>;
type Position = { merchantId: Types.ObjectId; variantId: string | Types.ObjectId; warehouseId: string | Types.ObjectId };
const insufficient = () => new ApiError(409, 'STOCK_LIMIT', 'The stock change exceeds the available quantity or the balance limit.');

export async function retryUnique<T>(operation: (session: ClientSession) => Promise<T>) {
    try { return await mongoose.connection.transaction(operation); }
    catch (error) {
        if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 11000) throw error;
        return await mongoose.connection.transaction(operation);
    }
}

async function applyAdjustment(merchantId: Types.ObjectId, actor: Types.ObjectId, input: Instruction, session: ClientSession, publish?: PublishMerchantEvent) {
    const position = { merchantId, variantId: input.variantId, warehouseId: input.warehouseId };
    const fingerprint = digest(JSON.stringify({
        variantId: input.variantId, warehouseId: input.warehouseId, action: input.action, quantity: input.quantity, note: input.note,
    }));
    const previous = await Adjustment.findOne({ merchantId, key: input.key }).select('+fingerprint').session(session).lean();
    if (previous) {
        if (previous.fingerprint !== fingerprint) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This stock request key was already used for a different change.');
        return;
    }
    if (!await Variant.exists({ merchantId, _id: input.variantId }).session(session) ||
        !await Warehouse.exists({ merchantId, _id: input.warehouseId }).session(session)) {
        throw new ApiError(404, 'POSITION_NOT_FOUND', 'Variant or warehouse not found.');
    }
    await Balance.updateOne(position, { $setOnInsert: position }, { upsert: true, session });
    const before = publish ? await Balance.findOne(position).session(session).lean() : undefined;
    const quantity = input.quantity;
    const adjustments: Record<Exclude<Instruction['action'], 'threshold'>, {
        condition: object; increment: { available: number; damaged?: number };
    }> = {
        receive: { condition: { $expr: { $lte: [{ $add: ['$available', '$reserved', '$damaged'] }, maxStock - quantity] } }, increment: { available: quantity } },
        remove: { condition: { available: { $gte: quantity } }, increment: { available: -quantity } },
        damage: { condition: { available: { $gte: quantity }, damaged: { $lte: maxStock - quantity } }, increment: { available: -quantity, damaged: quantity } },
        repair: { condition: { damaged: { $gte: quantity }, available: { $lte: maxStock - quantity } }, increment: { available: quantity, damaged: -quantity } },
    };
    if (input.action === 'threshold') {
        await Balance.updateOne(position, { $set: { lowThreshold: quantity } }, { session });
    } else {
        const { condition, increment } = adjustments[input.action];
        const result = await Balance.updateOne({ ...position, ...condition }, { $inc: increment }, { session });
        if (!result.modifiedCount) throw insufficient();
    }
    await Adjustment.create([{ ...position, actor, key: input.key, fingerprint, action: input.action, quantity, note: input.note }], { session });
    if (publish) {
        await publish(merchantId, 'inventory.updated', input.variantId, session);
        if (before && before.available > before.lowThreshold) {
            const balance = await Balance.findOne(position).session(session).lean();
            if (balance && balance.available <= balance.lowThreshold) await publish(merchantId, 'inventory.low_stock', input.variantId, session);
        }
    }
}

export async function adjustStock(merchantId: Types.ObjectId, actor: Types.ObjectId, items: readonly Instruction[], publish?: PublishMerchantEvent) {
    return retryUnique(async session => {
        for (const item of items) await applyAdjustment(merchantId, actor, item, session, publish);
    });
}

type Hold = Position & { reference: string; quantity: number; expiresAt: Date };

export async function reserveStock(input: Hold, session: ClientSession) {
    const { merchantId, variantId, warehouseId, reference, quantity, expiresAt } = input;
    const position = { merchantId, variantId, warehouseId };
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1_000_000 || !reference || reference.length > 150) {
        throw new ApiError(400, 'INVALID_RESERVATION', 'Invalid stock reservation.');
    }
    const existing = await Reservation.findOne({ merchantId, reference }).session(session);
    if (existing) {
        if (existing.variantId.toString() !== variantId.toString() || existing.warehouseId.toString() !== warehouseId.toString() || existing.quantity !== quantity) {
            throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'This reservation reference is already in use.');
        }
        return existing;
    }
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) {
        throw new ApiError(400, 'INVALID_RESERVATION', 'The hold must expire in the future.');
    }
    const variant = await Variant.findOne({ _id: variantId, merchantId, status: 'active' }).select('productId').session(session).lean();
    if (!variant || !await Product.exists({ merchantId, _id: variant.productId, status: 'published' }).session(session)) {
        throw new ApiError(409, 'VARIANT_UNAVAILABLE', 'The variant is unavailable for reservation.');
    }
    const update = await Balance.updateOne(
        { ...position, available: { $gte: quantity }, reserved: { $lte: maxStock - quantity } },
        { $inc: { available: -quantity, reserved: quantity } },
        { session },
    );
    if (!update.modifiedCount) throw insufficient();
    const [hold] = await Reservation.create([{ ...position, reference, quantity, expiresAt }], { session });
    return hold;
}

export async function finalizeReservation(merchantId: Types.ObjectId, reference: string, action: 'committed' | 'released' | 'expired', session: ClientSession) {
    const hold = await Reservation.findOne({ merchantId, reference }).session(session);
    if (!hold) throw new ApiError(404, 'RESERVATION_NOT_FOUND', 'Stock reservation not found.');
    if (hold.status === action) return hold;
    if (hold.status !== 'held') throw new ApiError(409, 'RESERVATION_CLOSED', 'This reservation has already been finalized.');
    const now = new Date();
    if ((action === 'committed' && hold.expiresAt <= now) || (action === 'expired' && hold.expiresAt > now)) {
        throw new ApiError(409, 'RESERVATION_TIMING', 'The hold cannot be finalized at this time.');
    }
    const position = { merchantId, variantId: hold.variantId, warehouseId: hold.warehouseId };
    const destination = action === 'committed' ? 'sold' : 'available';
    const change = await Balance.updateOne(
        { ...position, reserved: { $gte: hold.quantity }, [destination]: { $lte: (destination === 'sold' ? Number.MAX_SAFE_INTEGER : maxStock) - hold.quantity } },
        { $inc: { reserved: -hold.quantity, [destination]: hold.quantity } },
        { session },
    );
    if (!change.modifiedCount) throw insufficient();
    hold.status = action;
    await hold.save({ session });
    return hold;
}

export async function releaseExpiredReservations() {
    const candidates = await Reservation.find({ status: 'held', expiresAt: { $lte: new Date() } }).sort({ expiresAt: 1 }).limit(100).lean();
    let released = 0;
    for (const hold of candidates) {
        try {
            await mongoose.connection.transaction(session => finalizeReservation(hold.merchantId, hold.reference, 'expired', session));
            released++;
        } catch (error) {
            if (!(error instanceof ApiError) || error.code !== 'RESERVATION_CLOSED') throw error;
        }
    }
    return released;
}

export async function reverseCommittedReservation(merchantId: Types.ObjectId, reference: string, session: ClientSession) {
    const hold = await Reservation.findOne({ merchantId, reference }).session(session);
    if (!hold) throw new ApiError(404, 'RESERVATION_NOT_FOUND', 'Stock reservation not found.');
    if (hold.status === 'reversed') return hold;
    if (hold.status !== 'committed') throw new ApiError(409, 'RESERVATION_CLOSED', 'This reservation cannot be reversed.');
    const position = { merchantId, variantId: hold.variantId, warehouseId: hold.warehouseId };
    const change = await Balance.updateOne(
        {
            ...position, sold: { $gte: hold.quantity },
            $expr: { $lte: [{ $add: ['$available', '$reserved', '$damaged'] }, maxStock - hold.quantity] },
        },
        { $inc: { sold: -hold.quantity, available: hold.quantity } }, { session },
    );
    if (!change.modifiedCount) throw insufficient();
    hold.status = 'reversed';
    await hold.save({ session });
    return hold;
}
