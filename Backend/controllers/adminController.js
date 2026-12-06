import mongoose from "mongoose";
import orderModel from "../models/orderModel.js";
import productModel from "../models/productModel.js";
import userModel from "../models/userModel.js";
import reviewModel from "../models/reviewModel.js";
import { CANCELLED, RETURNED, ORDER_STATUSES, awaitingPayment } from "../utils/orderStatus.js";
import { STORE_TIMEZONE, lastDays, startOfDay } from "../utils/storeTime.js";
import { GOING_AHEAD, attentionCounts } from "../services/orderQueries.js";
import { emailStatus, sendTestEmail } from "../utils/email.js";

// Sizes with this many or fewer left count as running low (the same as the products page)
export const LOW_STOCK = 5;

// Orders that count as sales: not cancelled, not returned, and paid (or cash on delivery)
const SALE = { status: { $nin: [CANCELLED, RETURNED] }, ...GOING_AHEAD };

const AWAITING_PAYMENT_LABEL = "Awaiting payment";

const fail = (res, error) => {
    console.log(error);
    res.json({ success: false, message: error.message });
};

const round = (amount) => Math.round(amount * 100) / 100;
const idFrom = (ms) => mongoose.Types.ObjectId.createFromTime(Math.floor(ms / 1000));

const summary = (rows) => {
    const sales = round(rows.reduce((sum, row) => sum + row.sales, 0));
    const orders = rows.reduce((sum, row) => sum + row.orders, 0);
    const items = rows.reduce((sum, row) => sum + row.items, 0);
    return { sales, orders, items, average: orders ? round(sales / orders) : 0 };
};

// Sales, orders and the rest for the last `days` days (today included), with the same
// numbers for the days before, to compare
export const dashboardStats = async (days, now = Date.now()) => {
    const keys = lastDays(days * 2, now);
    const previousKeys = keys.slice(0, days);
    const currentKeys = keys.slice(days);
    const previousStart = startOfDay(previousKeys[0]);
    const currentStart = startOfDay(currentKeys[0]);

    const [orderFacts] = await orderModel.aggregate([
        { $match: { date: { $gte: previousStart, $lte: now } } },
        {
            $addFields: {
                day: { $dateToString: { format: "%Y-%m-%d", date: { $toDate: "$date" }, timezone: STORE_TIMEZONE } },
                current: { $gte: ["$date", currentStart] },
            },
        },
        {
            $facet: {
                daily: [
                    { $match: SALE },
                    { $group: { _id: "$day", sales: { $sum: "$amount" }, orders: { $sum: 1 }, items: { $sum: { $sum: "$items.quantity" } } } },
                ],
                statuses: [
                    { $match: { current: true } },
                    {
                        $group: {
                            _id: { status: "$status", unpaid: { $and: [{ $ne: ["$paymentMethod", "COD"] }, { $eq: ["$payment", false] }] } },
                            count: { $sum: 1 },
                        },
                    },
                ],
                methods: [
                    { $match: { current: true, ...SALE } },
                    { $group: { _id: "$paymentMethod", orders: { $sum: 1 }, sales: { $sum: "$amount" } } },
                    { $sort: { orders: -1, _id: 1 } },
                ],
                products: [
                    { $match: { current: true, ...SALE } },
                    { $unwind: "$items" },
                    {
                        $group: {
                            _id: { $toString: "$items._id" },
                            name: { $last: "$items.name" },
                            image: { $last: { $arrayElemAt: ["$items.image", 0] } },
                            units: { $sum: "$items.quantity" },
                            sales: { $sum: { $multiply: ["$items.price", "$items.quantity"] } },
                        },
                    },
                    { $sort: { units: -1, sales: -1, _id: 1 } },
                    { $limit: 5 },
                ],
                coupons: [
                    { $match: { current: true, couponCode: { $type: "string" }, ...SALE } },
                    { $group: { _id: "$couponCode", orders: { $sum: 1 }, discount: { $sum: "$discount" } } },
                    { $sort: { orders: -1, discount: -1, _id: 1 } },
                ],
            },
        },
    ]);

    const byDay = new Map(orderFacts.daily.map((row) => [row._id, row]));
    const dayRow = (key) => ({ date: key, sales: round(byDay.get(key)?.sales ?? 0), orders: byDay.get(key)?.orders ?? 0, items: byDay.get(key)?.items ?? 0 });
    const daily = currentKeys.map(dayRow);

    // "Awaiting payment" is shown in place of the status of online orders not yet paid
    const statusCounts = new Map();
    for (const { _id, count } of orderFacts.statuses) {
        const label = _id.unpaid && _id.status !== CANCELLED ? AWAITING_PAYMENT_LABEL : _id.status;
        statusCounts.set(label, (statusCounts.get(label) ?? 0) + count);
    }
    const statusOrder = [AWAITING_PAYMENT_LABEL, ...ORDER_STATUSES];
    const statuses = [...statusCounts]
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count || statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status));

    const [customers, previousCustomers, reviewFacts, stock, attention, recent] = await Promise.all([
        userModel.countDocuments({ _id: { $gte: idFrom(currentStart) } }),
        userModel.countDocuments({ _id: { $gte: idFrom(previousStart), $lt: idFrom(currentStart) } }),
        reviewModel.aggregate([
            { $match: { createdAt: { $gte: new Date(currentStart) } } },
            {
                $group: {
                    _id: null,
                    count: { $sum: 1 },
                    average: { $avg: "$rating" },
                    low: { $sum: { $cond: [{ $lte: ["$rating", 2] }, 1, 0] } },
                },
            },
        ]),
        productModel.aggregate([
            { $match: { "sizes.0": { $exists: true } } },
            {
                $project: {
                    name: 1,
                    image: { $arrayElemAt: ["$image", 0] },
                    sizes: 1,
                    lowest: { $min: "$sizes.stock" },
                    soldOutSizes: { $size: { $filter: { input: "$sizes", cond: { $eq: ["$$this.stock", 0] } } } },
                },
            },
            { $match: { lowest: { $lte: LOW_STOCK } } },
            { $sort: { lowest: 1, soldOutSizes: -1, name: 1 } },
            {
                $facet: {
                    list: [{ $limit: 6 }],
                    counts: [{ $group: { _id: null, low: { $sum: 1 }, soldOut: { $sum: { $cond: [{ $gt: ["$soldOutSizes", 0] }, 1, 0] } } } }],
                },
            },
        ]),
        attentionCounts(),
        orderModel
            .find({}, { address: 1, amount: 1, status: 1, payment: 1, paymentMethod: 1, date: 1, "items.quantity": 1 })
            .sort({ date: -1, _id: -1 })
            .limit(6),
    ]);

    const [reviewSummary] = reviewFacts;
    const [stockFacts] = stock;

    return {
        days,
        from: currentKeys[0],
        to: currentKeys.at(-1),
        timezone: STORE_TIMEZONE,
        totals: summary(daily),
        previous: summary(previousKeys.map(dayRow)),
        daily: daily.map(({ date, sales, orders }) => ({ date, sales, orders })),
        statuses,
        methods: orderFacts.methods.map(({ _id, orders, sales }) => ({ method: _id, orders, sales: round(sales) })),
        topProducts: orderFacts.products.map(({ _id, ...product }) => ({ productId: _id, ...product, sales: round(product.sales) })),
        coupons: {
            orders: orderFacts.coupons.reduce((sum, row) => sum + row.orders, 0),
            discount: round(orderFacts.coupons.reduce((sum, row) => sum + (row.discount ?? 0), 0)),
            codes: orderFacts.coupons.slice(0, 5).map(({ _id, orders, discount }) => ({ code: _id, orders, discount: round(discount ?? 0) })),
        },
        customers: { new: customers, previous: previousCustomers },
        reviews: {
            count: reviewSummary?.count ?? 0,
            average: reviewSummary ? Math.round(reviewSummary.average * 10) / 10 : 0,
            low: reviewSummary?.low ?? 0,
        },
        stock: {
            low: stockFacts.counts[0]?.low ?? 0,
            soldOut: stockFacts.counts[0]?.soldOut ?? 0,
            products: stockFacts.list.map(({ _id, name, image, sizes }) => ({
                _id, name, image,
                sizes: sizes.filter((entry) => entry.stock <= LOW_STOCK).map(({ size, stock: left }) => ({ size, stock: left })),
            })),
        },
        attention,
        recentOrders: recent.map((order) => ({
            _id: order._id,
            date: order.date,
            amount: order.amount,
            status: awaitingPayment(order) && order.status !== CANCELLED ? AWAITING_PAYMENT_LABEL : order.status,
            paymentMethod: order.paymentMethod,
            customer: [order.address?.firstName, order.address?.lastName].filter(Boolean).join(" "),
            items: order.items.reduce((sum, item) => sum + (item.quantity ?? 0), 0),
        })),
    };
};

// POST /api/admin/stats { days: 7 | 30 | 90 }
const getStats = async (req, res) => {
    try {
        res.json({ success: true, stats: await dashboardStats(req.body.days) });
    } catch (error) {
        fail(res, error);
    }
};

// POST /api/admin/attention: counts for the badges in the admin menu
const getAttention = async (req, res) => {
    try {
        res.json({ success: true, ...(await attentionCounts()) });
    } catch (error) {
        fail(res, error);
    }
};

// POST /api/admin/email: how emails are sent and whether the last one went out
const getEmailStatus = (req, res) => {
    res.json({ success: true, email: { ...emailStatus(), adminEmail: process.env.ADMIN_EMAIL } });
};

// POST /api/admin/email/test { to }: sends a test email and waits for the service's answer,
// so the admin sees exactly why it failed
const testEmail = async (req, res) => {
    try {
        await sendTestEmail(req.body.to);
        res.json({
            success: true,
            message: `Test email sent to ${req.body.to}. It can take a minute to arrive; check spam too.`,
            email: emailStatus(),
        });
    } catch (error) {
        res.json({ success: false, message: error.message, email: emailStatus() });
    }
};

export { getStats, getAttention, getEmailStatus, testEmail };
