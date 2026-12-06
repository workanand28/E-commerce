import userModel from "../models/userModel.js";
import { sendEmail, sendLater, layout, storeUrl } from "./email.js";
import { deliveryCharge } from "./orderPricing.js";
import { returnDeadline } from "./orderStatus.js";
import { notifyUser } from "../services/notificationService.js";

// Emails that keep customers up to date on their orders.

const money = (amount) => `₹${Number(amount).toLocaleString("en-IN")}`;

// Short order number shown to customers, the same one the store shows
export const orderNumber = (order) => String(order._id).slice(-8).toUpperCase();

const day = (date) => new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

const itemLines = (order) => [
    ...order.items.map((item) => `${item.quantity} × ${item.name}, size ${item.size}: ${money(item.price * item.quantity)}`),
    ...(order.discount > 0 ? [`Discount (code ${order.couponCode}): −${money(order.discount)}`] : []),
    `Delivery: ${money(deliveryCharge)}`,
    `Total: ${money(order.amount)}`,
];

const refundLine = (order) => {
    if (!order.refund) return [];
    if (order.refund.method === "manual") {
        return [`We'll contact you to pay back ${money(order.refund.amount)}.`];
    }
    if (order.refund.status === "processed") {
        return [`We've refunded ${money(order.refund.amount)} to your original payment method. Banks usually show it within 5–7 working days.`];
    }
    return [`We've started a refund of ${money(order.refund.amount)} to your original payment method. Banks usually show it within 5–7 working days.`];
};

// subject, heading and lines for each kind of email
const messages = {
    placed: (order) => ({
        subject: `Order ${orderNumber(order)} confirmed`,
        heading: "Thanks for your order!",
        lines: [
            `Order ${orderNumber(order)} is confirmed. We'll email you when it ships.`,
            ...itemLines(order),
            order.paymentMethod === "COD"
                ? `Please pay ${money(order.amount)} in cash when it arrives.`
                : `Paid with ${order.paymentMethod}.`,
        ],
    }),
    Shipped: (order) => ({
        subject: `Order ${orderNumber(order)} has shipped`,
        heading: "Your order is on its way",
        lines: [`Order ${orderNumber(order)} has left our warehouse.`],
    }),
    "Out for delivery": (order) => ({
        subject: `Order ${orderNumber(order)} is out for delivery`,
        heading: "Arriving today",
        lines: [
            `Order ${orderNumber(order)} is out for delivery.`,
            ...(order.paymentMethod === "COD" ? [`Please keep ${money(order.amount)} ready in cash.`] : []),
        ],
    }),
    Delivered: (order) => ({
        subject: `Order ${orderNumber(order)} was delivered`,
        heading: "Your order was delivered",
        lines: [
            `Order ${orderNumber(order)} was delivered. We hope you like it!`,
            `Not quite right? You can ask to return it until ${day(returnDeadline(order))}.`,
        ],
    }),
    cancelled: (order) => ({
        subject: `Order ${orderNumber(order)} was cancelled`,
        heading: "Your order was cancelled",
        lines: [
            order.cancelledBy === "store"
                ? `We're sorry, we had to cancel order ${orderNumber(order)}: ${order.cancelReason}`
                : `Order ${orderNumber(order)} was cancelled as you asked.`,
            ...refundLine(order),
        ],
    }),
    return_requested: (order) => ({
        subject: `Return requested for order ${orderNumber(order)}`,
        heading: "We got your return request",
        lines: [`We'll look at your request to return order ${orderNumber(order)} and email you when we've decided.`],
    }),
    return_approved: (order) => ({
        subject: `Return approved for order ${orderNumber(order)}`,
        heading: "Your return was approved",
        lines: [
            `Your return of order ${orderNumber(order)} was approved.`,
            ...(order.returnRequest?.note ? [order.returnRequest.note] : []),
            ...refundLine(order),
        ],
    }),
    return_rejected: (order) => ({
        subject: `Return request for order ${orderNumber(order)}`,
        heading: "We couldn't accept your return",
        lines: [
            `We're sorry, we couldn't accept the return of order ${orderNumber(order)}.`,
            ...(order.returnRequest?.note ? [`Reason: ${order.returnRequest.note}`] : []),
        ],
    }),
    refunded: (order) => ({
        subject: `Refund for order ${orderNumber(order)}`,
        heading: "Your refund is done",
        lines: [`We've refunded ${money(order.refund.amount)} for order ${orderNumber(order)}.`, "Banks usually show it within 5–7 working days."],
    }),
};

export const ORDER_EMAILS = Object.keys(messages);

const notificationCopy = (order, kind) => {
    const number = orderNumber(order);
    const content = {
        placed: ["order_placed", `Order ${number} confirmed`, "Your order has been confirmed."],
        Shipped: ["order_shipped", `Order ${number} has shipped`, "Your order is on its way."],
        "Out for delivery": ["order_out_for_delivery", `Order ${number} is out for delivery`, "Your order is arriving today."],
        Delivered: ["order_delivered", `Order ${number} was delivered`, "Your order has been delivered."],
        cancelled: ["order_cancelled", `Order ${number} was cancelled`, order.cancelReason || "Your order was cancelled."],
        return_requested: ["return_requested", `Return requested for order ${number}`, "Your return request is being reviewed."],
        return_approved: ["return_approved", `Return approved for order ${number}`, "Your return request was approved."],
        return_rejected: ["return_rejected", `Return declined for order ${number}`, "Your return request was declined."],
        refunded: ["order_refunded", `Refund for order ${number}`, `Your refund of ${money(order.refund?.amount ?? order.amount)} has been processed.`],
    }[kind];
    return content && { type: "order", event: content[0], title: content[1], message: content[2], link: "/orders" };
};

// Emails the customer about their order. Never throws, and doesn't wait for the mail
// service: a failed email is logged and doesn't undo or slow the change that triggered it.
export const notifyCustomer = async (order, kind) => {
    const notification = notificationCopy(order, kind);
    if (notification) await notifyUser(order.userId, notification);

    try {
        const build = messages[kind];
        if (!build) return;
        const user = await userModel.findById(order.userId, { name: 1, email: 1 });
        const to = user?.email || order.address?.email;
        if (!to) return;
        const { subject, heading, lines } = build(order);
        sendLater(`"${kind}" email for order ${order._id}`, () => sendEmail({
            to,
            subject,
            ...layout({
                heading,
                lines: user?.name ? [`Hi ${user.name},`, ...lines] : lines,
                buttonText: "View your orders",
                link: `${storeUrl()}/orders`,
                footer: "You're getting this email because you ordered from Z-Collections.",
            }),
        }));
    } catch (error) {
        console.log(`Could not send the "${kind}" email for order ${order?._id}:`, error);
    }
};
