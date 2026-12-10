import type { PipelineStage, Types } from 'mongoose';
import { SellerOrder } from '../models/order.js';
import { CheckoutPayment } from '../models/payment.js';
import { RefundAllocation } from '../models/returns.js';
import { SettlementEntry } from '../models/settlement.js';
import { currencies } from './catalog.js';

const moneyKeys = ['orderedMinor', 'capturedMinor', 'earningsGrossMinor', 'refundMinor', 'commissionMinor', 'feesMinor', 'shippingMinor', 'netMinor'] as const;
const countKeys = ['orders', 'delivered', 'captures'] as const;
type Amounts = Record<typeof moneyKeys[number], string> & Record<typeof countKeys[number], number>;
type Day = Amounts & { date: string; currency: string };
const currencyCodes = currencies.options;
const decimalMinor = (field: string) => ({ $toDecimal: { $toLong: field } });
const day = (field: string) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: 'UTC' } });

export async function merchantReport(merchantId: Types.ObjectId, from: string, to: string) {
    const end = new Date(to + 'T00:00:00.000Z');
    end.setUTCDate(end.getUTCDate() + 1);
    const range = { $gte: new Date(from + 'T00:00:00.000Z'), $lt: end };
    const scope = { merchantId, currency: { $in: currencyCodes } };
    const collect = Object.fromEntries([...moneyKeys, ...countKeys].map(key => [key, { $sum: '$' + key }]));
    const fields = Object.fromEntries(moneyKeys.map(key => [key, { $toString: '$' + key }]));
    const pipeline: PipelineStage[] = [
        { $match: { ...scope, createdAt: range } },
        { $project: {
            date: day('$createdAt'), currency: 1, orders: { $literal: 1 },
            delivered: { $cond: [{ $eq: ['$fulfillment', 'delivered'] }, 1, 0] }, orderedMinor: decimalMinor('$totalMinor'),
        } },
        { $unionWith: { coll: CheckoutPayment.collection.name, pipeline: [
            { $match: { capturedAt: range, capturedPaymentId: { $exists: true }, currency: { $in: currencyCodes } } },
            { $lookup: {
                from: SellerOrder.collection.name, localField: 'orderIds', foreignField: '_id',
                pipeline: [{ $match: { merchantId } }, { $project: { totalMinor: 1, currency: 1 } }], as: 'orders',
            } },
            { $unwind: '$orders' },
            { $match: { $expr: { $eq: ['$currency', '$orders.currency'] } } },
            { $project: { date: day('$capturedAt'), currency: 1, captures: { $literal: 1 }, capturedMinor: decimalMinor('$orders.totalMinor') } },
        ] } },
        { $unionWith: { coll: SettlementEntry.collection.name, pipeline: [
            { $match: { ...scope, createdAt: range } },
            { $project: {
                date: day('$createdAt'), currency: 1,
                earningsGrossMinor: { $cond: [{ $eq: ['$kind', 'earning'] }, decimalMinor('$grossMinor'), 0] },
                refundMinor: { $cond: [{ $eq: ['$kind', 'full-refund'] }, { $multiply: [-1, decimalMinor('$grossMinor')] }, 0] },
                commissionMinor: decimalMinor('$commissionMinor'), feesMinor: decimalMinor('$transactionFeeMinor'),
                shippingMinor: decimalMinor('$shippingDeductionMinor'), netMinor: decimalMinor('$netMinor'),
            } },
        ] } },
        { $unionWith: { coll: RefundAllocation.collection.name, pipeline: [
            { $match: { ...scope, createdAt: range, policyVersion: { $exists: true } } },
            { $project: {
                date: day('$createdAt'), currency: 1, refundMinor: decimalMinor('$amountMinor'),
                commissionMinor: { $multiply: [-1, decimalMinor('$commissionCreditMinor')] },
                netMinor: { $subtract: [decimalMinor('$commissionCreditMinor'), decimalMinor('$amountMinor')] },
            } },
        ] } },
        { $group: { _id: { date: '$date', currency: '$currency' }, ...collect } },
        { $sort: { '_id.date': 1, '_id.currency': 1 } },
        { $facet: {
            daily: [{ $project: { _id: 0, date: '$_id.date', currency: '$_id.currency', orders: 1, delivered: 1, captures: 1, ...fields } }],
            totals: [
                { $group: { _id: '$_id.currency', ...collect } },
                { $sort: { _id: 1 } },
                { $project: { _id: 0, currency: '$_id', orders: 1, delivered: 1, captures: 1, ...fields } },
            ],
        } },
    ];
    const [result] = await SellerOrder.aggregate<{ daily: Day[]; totals: (Amounts & { currency: string })[] }>(pipeline).option({ maxTimeMS: 8000 });
    return { from, to, daily: result?.daily ?? [], totals: result?.totals ?? [] };
}

export function reportCsv(rows: Day[]) {
    const headings = ['date_utc', 'currency', 'orders_placed', 'delivered_orders_placed', 'captures_recorded', 'ordered_minor',
        'captured_minor', 'earnings_gross_minor', 'ledger_refunds_minor', 'commission_minor', 'fees_minor', 'shipping_minor', 'ledger_net_minor'];
    return [headings.join(','), ...rows.map(row =>
        [row.date, row.currency, ...countKeys.map(key => row[key]), ...moneyKeys.map(key => row[key])].join(','))].join('\r\n') + '\r\n';
}
