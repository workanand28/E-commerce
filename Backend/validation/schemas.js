import { z } from "zod";
import { FULFILMENT_STATUSES } from "../utils/orderStatus.js";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const text = z.string().trim().min(1, "Required");

// ---------- users ----------

const email = z.string().trim().pipe(z.email("Please enter a valid email"));
// bcrypt only uses the first 72 bytes of a password
const password = z.string().min(6, "Password must be at least 6 characters").max(72);
// Tokens from reset and verification links: 64 hex characters
const linkToken = z.string().regex(/^[a-f\d]{64}$/i, "This link is invalid");

export const registerSchema = z.object({
    name: text.max(100),
    // Stored in lower case, so the same address can't sign up twice with different capitals
    email: z.string().trim().toLowerCase().pipe(z.email("Please enter a valid email")),
    password,
});

// Used for both customer and admin login
export const loginSchema = z.object({
    email: text,
    password: z.string().min(1, "Required"),
});

export const forgotPasswordSchema = z.object({ email });

export const resendVerificationSchema = z.object({ email });

export const resetPasswordSchema = z.object({ token: linkToken, password });

export const verifyEmailSchema = z.object({ token: linkToken });

export const updateProfileSchema = z.object({ name: text.max(100) });

export const changePasswordSchema = z.object({
    currentPassword: z.string().min(1, "Required"),
    newPassword: password,
});

// Delivery address, for orders and the address book
export const addressSchema = z.object({
    firstName: text.max(100),
    lastName: text.max(100),
    email,
    street: text.max(300),
    city: text.max(100),
    state: text.max(100),
    zipcode: text.max(20),
    country: text.max(100),
    phone: text.max(20),
});

export const addAddressSchema = z.object({ address: addressSchema });

export const updateAddressSchema = z.object({ id: objectId, address: addressSchema });

export const addressIdSchema = z.object({ id: objectId });

export const wishlistSchema = z.object({ productId: objectId });

// ---------- cart ----------

export const cartAddSchema = z.object({
    itemId: objectId,
    size: text,
});

export const cartUpdateSchema = z.object({
    itemId: objectId,
    size: text,
    quantity: z.number().int().min(0).max(100),
});

// A cart kept in the browser before logging in: { productId: { size: quantity } }
export const cartMergeSchema = z.object({
    cartData: z
        .record(objectId, z.record(text.max(10), z.number().int().min(0).max(100)))
        .refine((cart) => Object.keys(cart).length <= 100, "Too many products in the cart"),
});

// ---------- products ----------

// Multipart form fields arrive as strings; this parses one holding JSON, then checks the result
const jsonField = (schema, message) =>
    z
        .string()
        .transform((value, ctx) => {
            try {
                return JSON.parse(value);
            } catch {
                ctx.addIssue({ code: "custom", message });
                return z.NEVER;
            }
        })
        .pipe(schema);

const sizeStockSchema = z.object({
    size: text.max(10),
    stock: z.number().int("Stock must be a whole number").min(0, "Stock can't be negative").max(100000),
});

const sizesSchema = jsonField(
    z
        .array(sizeStockSchema)
        .min(1, "Select at least one size")
        .max(20)
        .refine((sizes) => new Set(sizes.map((entry) => entry.size)).size === sizes.length, "Each size can only be listed once"),
    "Select at least one size",
);

const detail = z.string().trim().max(300).optional();

export const addProductSchema = z.object({
    name: text.max(200),
    description: text.max(5000),
    price: z.coerce.number().positive("Price must be more than 0"),
    category: text,
    subCategory: text,
    sizes: sizesSchema,
    bestSeller: z
        .enum(["true", "false"])
        .optional()
        .transform((value) => value === "true"),
    material: detail,
    color: detail,
    fit: detail,
    occasion: detail,
    care: z.string().trim().max(1000).optional(),
});

// images lists the four image slots in order: an image the product already has, or null.
// A file uploaded as imageN replaces slot N.
export const updateProductSchema = addProductSchema.extend({
    id: objectId,
    images: jsonField(z.array(z.string().nullable()).max(4), "Invalid images"),
});

export const removeProductSchema = z.object({ id: objectId });

export const singleProductSchema = z.object({ productId: objectId });

// Query string of GET /api/product/list. Lists are comma separated: ?size=S,M
const csv = z
    .string()
    .transform((value) => value.split(",").map((item) => item.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(50)).max(20));

export const PRODUCT_SORTS = ["relevant", "newest", "price-asc", "price-desc", "rating"];

export const listProductsQuerySchema = z
    .object({
        q: z.string().trim().max(100).optional(),
        category: csv.optional(),
        subCategory: csv.optional(),
        size: csv.optional(),
        color: csv.optional(),
        minPrice: z.coerce.number().min(0).optional(),
        maxPrice: z.coerce.number().min(0).optional(),
        bestSeller: z.enum(["true"]).optional(),
        inStock: z.enum(["true"]).optional(),
        sort: z.enum(PRODUCT_SORTS, "Invalid sort").optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(48).optional(),
    });

// ---------- orders ----------


// The store sends whole product objects; only these fields are kept; prices come from the database
const orderItemSchema = z.object({
    _id: objectId,
    size: text,
    quantity: z.number().int().positive().max(100),
});

// A discount code as typed; an empty one counts as none
const optionalCouponCode = z.string().trim().max(30).optional().transform((value) => value || undefined);

export const placeOrderSchema = z.object({
    items: z.array(orderItemSchema).min(1, "Your cart is empty").max(100),
    address: addressSchema,
    couponCode: optionalCouponCode,
});

export const verifyStripeSchema = z.object({ orderId: objectId });

export const verifyRazorpaySchema = z.object({
    orderId: objectId,
    razorpay_order_id: z.string().optional(),
    razorpay_payment_id: z.string().optional(),
    razorpay_signature: z.string().optional(),
});

// The admin moves orders through the delivery steps; cancelling and returns have their own requests
export const updateStatusSchema = z.object({
    orderId: objectId,
    status: z.enum(FULFILMENT_STATUSES, "Invalid status"),
});

export const orderIdSchema = z.object({ orderId: objectId });

export const notificationIdSchema = z.object({ notificationId: objectId });

export const notificationListSchema = z.object({
    page: z.number().int().min(1).default(1),
    limit: z.number().int().min(1).max(50).default(20),
    unreadOnly: z.boolean().default(false),
});

const optionalNote = z.string().trim().max(500).optional().transform((value) => value || undefined);

export const cancelOrderSchema = z.object({ orderId: objectId, reason: optionalNote });

export const adminCancelOrderSchema = z.object({ orderId: objectId, reason: text.max(500) });

export const returnRequestSchema = z.object({ orderId: objectId, reason: text.max(500) });

export const decideReturnSchema = z.object({ orderId: objectId, approve: z.boolean(), note: optionalNote });

// The admin's order lists. Dates are the store's days, e.g. "2026-12-04".
export const ORDER_VIEW_NAMES = ["all", "action", "toship", "active", "unpaid", "closed", "returns", "refunds", "decided"];
const day = z.iso.date("Use a date like 2026-12-04");

export const listOrdersSchema = z
    .object({
        view: z.enum(ORDER_VIEW_NAMES, "Unknown list").default("all"),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(100).default(20),
        q: z.string().trim().max(100).optional().transform((value) => value || undefined),
        method: z.enum(["COD", "Stripe", "Razorpay"], "Unknown payment method").optional(),
        from: day.optional(),
        to: day.optional(),
        counts: z.boolean().default(true),
    })
    .refine((body) => !body.from || !body.to || body.from <= body.to, { message: "The start date is after the end date", path: ["from"] });

// ---------- admin dashboard ----------

export const STATS_PERIODS = [7, 30, 90];

// The admin's "Send a test email"
export const testEmailSchema = z.object({ to: email });

export const statsSchema = z.object({
    days: z.union(STATS_PERIODS.map((value) => z.literal(value)), "Choose 7, 30 or 90 days").default(30),
});

// ---------- reviews ----------

export const REVIEW_SORTS = ["newest", "highest", "lowest"];

export const reviewListQuerySchema = z.object({
    productId: objectId,
    sort: z.enum(REVIEW_SORTS, "Invalid sort").optional(),
    page: z.coerce.number().int().min(1).optional(),
});

export const productIdSchema = z.object({ productId: objectId });

export const saveReviewSchema = z.object({
    productId: objectId,
    rating: z.number({ error: "Choose a star rating" }).int().min(1, "Choose a star rating").max(5),
    title: z.string().trim().max(100).optional().transform((value) => value || undefined),
    comment: z.string().trim().min(10, "Tell other shoppers a little more (at least 10 characters)").max(2000),
    fit: z.enum(["small", "true", "large"]).optional(),
});

// The admin's review list
export const adminReviewListSchema = z.object({
    page: z.number().int().min(1).default(1),
    show: z.enum(["all", "visible", "hidden", "low", "unanswered"], "Unknown list").default("all"),
    rating: z.number().int().min(1).max(5).optional(),
    q: z.string().trim().max(100).optional().transform((value) => value || undefined),
});

export const reviewIdSchema = z.object({ id: objectId });

export const hideReviewSchema = z.object({ id: objectId, hidden: z.boolean() });

// An empty reply removes it
export const replyReviewSchema = z.object({ id: objectId, text: z.string().trim().max(1000) });

// ---------- coupons ----------

export const applyCouponSchema = z.object({
    code: z.string().trim().min(1, "Enter a code").max(30),
    items: z.array(orderItemSchema).min(1, "Your cart is empty").max(100),
});

const money = (message) => z.number(message).min(0).max(10000000);

export const addCouponSchema = z
    .object({
        code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, "Use 3 to 20 letters or numbers, with no spaces"),
        description: z.string().trim().max(200).optional().transform((value) => value || undefined),
        type: z.enum(["percent", "flat"], "Choose percentage or flat amount"),
        value: z.number("Enter the discount").positive("The discount must be more than 0"),
        minOrder: money("Invalid minimum order").optional(),
        maxDiscount: money("Invalid maximum discount").positive().optional(),
        expiresAt: z.iso.datetime({ offset: true, error: "Invalid expiry date" }).transform((value) => new Date(value)).optional(),
        usageLimit: z.number().int().positive("The total uses must be at least 1").optional(),
        perUserLimit: z.number().int().min(0).max(1000).optional(),
        public: z.boolean().optional(),
    })
    .refine((coupon) => coupon.type !== "percent" || coupon.value <= 100, { message: "A percentage can't be more than 100", path: ["value"] });

export const updateCouponSchema = z.object({ id: objectId, active: z.boolean() });

// Changes to a code. The code itself stays the same, as orders refer to it.
// null clears a limit (no cap, no expiry, no total limit).
export const editCouponSchema = z
    .object({
        id: objectId,
        description: z.string().trim().max(200).optional(),
        type: z.enum(["percent", "flat"], "Choose percentage or flat amount"),
        value: z.number("Enter the discount").positive("The discount must be more than 0"),
        minOrder: money("Invalid minimum order").optional(),
        maxDiscount: money("Invalid maximum discount").positive().nullable().optional(),
        expiresAt: z.iso.datetime({ offset: true, error: "Invalid expiry date" }).transform((value) => new Date(value)).nullable().optional(),
        usageLimit: z.number().int().positive("The total uses must be at least 1").nullable().optional(),
        perUserLimit: z.number().int().min(0).max(1000).optional(),
        public: z.boolean().optional(),
    })
    .refine((coupon) => coupon.type !== "percent" || coupon.value <= 100, { message: "A percentage can't be more than 100", path: ["value"] });

export const couponIdSchema = z.object({ id: objectId });

// ---------- Stylist chat ----------

// The conversation so far, sent with each new message. Earlier replies carry the ids of the
// product cards they showed.
export const stylistChatSchema = z
    .object({
        messages: z
            .array(
                z.object({
                    role: z.enum(["user", "assistant"]),
                    content: z.string().trim().min(1).max(4000),
                    products: z.array(objectId).max(4).optional(),
                }),
            )
            .min(1)
            .max(40),
    })
    .refine((body) => Array.isArray(body.messages) && body.messages[0]?.role === "user" && body.messages.at(-1)?.role === "user", {
        message: "The conversation must start and end with a message from the shopper",
        path: ["messages"],
    })
    .refine((body) => !Array.isArray(body.messages) || body.messages.every((message) =>
        !message || message.role !== "user" || typeof message.content !== "string" || message.content.length <= 1000
    ), {
        message: "Messages can be up to 1000 characters",
        path: ["messages"],
    });
