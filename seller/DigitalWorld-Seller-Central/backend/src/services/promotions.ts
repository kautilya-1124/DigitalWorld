import { Types, type ClientSession, type InferSchemaType } from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/errors.js';
import { Promotion } from '../models/promotion.js';
import { categories, currencies, marketplace, objectId } from './catalog.js';

const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/);
const minor = z.number().int().min(0).max(50_000_000_000_000);
export const checkoutCoupon = z.object({ merchantId: objectId.transform(id => id.toLowerCase()), code }).strict();
export const campaignInput = z.object({
    marketplace, currency: currencies, name: z.string().trim().min(2).max(100),
    kind: z.enum(['percentage', 'fixed']), value: minor.positive(),
    code: code.optional(), redemptionLimit: z.number().int().min(1).max(1_000_000_000).optional(),
    minimumMinor: minor.default(0), productId: objectId.optional(), category: z.string().optional(),
    startsAt: z.iso.datetime().transform(value => new Date(value)), endsAt: z.iso.datetime().transform(value => new Date(value)),
}).strict().superRefine((value, context) => {
    const validCategories: readonly string[] = categories[value.marketplace];
    if (value.kind === 'percentage' && value.value > 10_000) context.addIssue({ code: 'custom', path: ['value'] });
    if (value.endsAt <= value.startsAt) context.addIssue({ code: 'custom', path: ['endsAt'] });
    if (value.category !== undefined && (value.productId || !validCategories.includes(value.category))) context.addIssue({ code: 'custom', path: ['category'] });
});

type Campaign = InferSchemaType<typeof Promotion.schema> & { _id: Types.ObjectId };
type Line = { productId: Types.ObjectId; category: string; unitPriceMinor: number; quantity: number };
export const couponUnavailable = () => new ApiError(409, 'COUPON_UNAVAILABLE', 'The coupon is unavailable for these items.');

function campaignDiscount(campaign: Campaign, lines: Line[]) {
    const eligible = lines.map(line => {
        const matches = (!campaign.productId || line.productId.equals(campaign.productId)) &&
            (!campaign.category || line.category === campaign.category);
        return matches ? line.quantity * line.unitPriceMinor : 0;
    });
    const subtotal = eligible.reduce((sum, amount) => sum + amount, 0);
    if (subtotal === 0 || subtotal < campaign.minimumMinor) return;
    const amount = campaign.kind === 'fixed' ? Math.min(subtotal, campaign.value)
        : Number(BigInt(subtotal) * BigInt(campaign.value) / 10_000n);
    if (amount === 0) return;
    let cumulative = 0n;
    let allocated = 0;
    const discounts = eligible.map(lineAmount => {
        cumulative += BigInt(lineAmount);
        const next = Number(cumulative * BigInt(amount) / BigInt(subtotal));
        const discount = next - allocated;
        allocated = next;
        return discount;
    });
    return { id: campaign._id, name: campaign.name, code: campaign.code, amount, discounts };
}

export async function chooseCampaign(
    merchantId: Types.ObjectId, market: string, currency: string, lines: Line[], code: string | undefined, now: Date, session: ClientSession,
) {
    const filter = {
        merchantId, marketplace: market, currency, enabled: true, startsAt: { $lte: now }, endsAt: { $gt: now },
        $expr: { $or: [{ $eq: [{ $ifNull: ['$redemptionLimit', null] }, null] }, { $lt: ['$uses', '$redemptionLimit'] }] },
    };
    if (code) {
        const coupon = await Promotion.findOne({ ...filter, code }).session(session).lean();
        const discount = coupon && campaignDiscount(coupon, lines);
        if (discount) return discount;
    }
    let best: ReturnType<typeof campaignDiscount>;
    const campaigns = Promotion.find({ ...filter, code: null }).sort({ _id: 1 }).session(session).lean().cursor();
    for await (const campaign of campaigns) {
        const discount = campaignDiscount(campaign, lines);
        if (discount && (!best || discount.amount > best.amount)) best = discount;
    }
    return best;
}

export async function redeemCampaign(id: Types.ObjectId, merchantId: Types.ObjectId, discountMinor: number, session: ClientSession) {
    // Updating the campaign in the checkout transaction serializes redemptions and enable/disable changes.
    const result = await Promotion.updateOne({ _id: id, merchantId }, {
        $inc: { uses: 1, discountedMinor: Types.Decimal128.fromString(String(discountMinor)) },
    }, { session });
    if (!result.matchedCount) throw couponUnavailable();
}
