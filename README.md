# Z-Collections

A full-stack clothing store built with the MERN stack. It has three parts: a customer storefront, an admin panel and a REST API. Payments work by UPI and card (Razorpay, Stripe) or cash on delivery. On top of that there are live order updates, an AI stylist powered by Google Gemini, and an installable offline-capable app.

[![CI](https://github.com/mavihs13/E-commerce/actions/workflows/ci.yml/badge.svg)](https://github.com/mavihs13/E-commerce/actions/workflows/ci.yml)
![Node.js 20.19+](https://img.shields.io/badge/Node.js-20.19%2B-339933?logo=node.js&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Express 5](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-47A248?logo=mongodb&logoColor=white)

![The storefront home page with the AI stylist suggesting tops that go with blue jeans](docs/screenshots/storefront-stylist.webp)

## Contents

- [Highlights](#highlights)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Features](#features)
- [Security and reliability](#security-and-reliability)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Payments, email and the AI stylist](#payments-email-and-the-ai-stylist)
- [Testing](#testing)
- [Deployment](#deployment)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Upgrading a database from v1](#upgrading-a-database-from-v1)

## Highlights

- **A complete shop:** catalogue search and filters, stock per size, cart and wishlist, saved addresses, discount codes, reviews, order tracking, cancellations, returns and refunds.
- **Real payments, handled safely:** Razorpay (UPI first), Stripe and cash on delivery. Totals are computed on the server, payments are confirmed with the provider and signed webhooks, and stock can never be oversold.
- **Admin panel:** a sales dashboard, order workflow, returns queue, product and stock management, discount codes and review moderation.
- **Live updates:** order changes and notifications appear instantly in both apps over Socket.io.
- **AI stylist:** a chat that finds real, in-stock products and puts outfits together, built on the Gemini API with tool use and streaming.
- **Installable app:** the storefront is a PWA that opens offline with the last catalogue seen.
- **Production-ready:**
  - Rate limits, security headers, a CORS allow-list and a Content Security Policy.
  - Startup checks on the settings, a health check and graceful shutdown.
  - A Render Blueprint and a Dockerfile.
  - 328 API tests, plus Playwright end-to-end tests in CI.

## Screenshots

| Product page | Checkout |
|---|---|
| ![Product page with sizes, stock, fit summary and product details](docs/screenshots/product.webp) | ![Checkout with UPI recommended, card and cash on delivery, and a discount code applied](docs/screenshots/checkout.webp) |

| Admin dashboard | Stylist on a phone |
|---|---|
| ![Admin dashboard with items waiting, 30-day figures and sales by day](docs/screenshots/admin-dashboard.webp) | ![The AI stylist filling a phone screen, showing product cards](docs/screenshots/phone-stylist.webp) |

## Tech stack

| Part | Folder | Built with |
|---|---|---|
| Storefront | [`frontend/`](frontend/) | React 19, Vite, Tailwind CSS 4, React Router, Socket.io client, vite-plugin-pwa |
| Admin panel | [`admin/`](admin/) | React 19, Vite, Tailwind CSS 4, Recharts, Socket.io client |
| API | [`Backend/`](Backend/) | Node.js, Express 5, MongoDB with Mongoose, zod, Socket.io, helmet, express-rate-limit |
| Services | | Cloudinary (images), Stripe and Razorpay (payments), [useSend](https://usesend.com), Resend or any SMTP service (email), Google Gemini API (stylist) |
| Tests | [`Backend/tests/`](Backend/tests/), [`e2e/`](e2e/) | Vitest, Supertest, mongodb-memory-server, Playwright |

```
frontend (store) ─┐   REST + Socket.io   ┌─► MongoDB     users, products, orders, reviews
                  ├─► Backend API ───────┼─► Cloudinary  product images
admin (panel) ────┘                      ├─► Stripe / Razorpay  payments and refunds
                                         ├─► useSend / Resend  account and order emails
                                         └─► Gemini API  AI stylist (optional)
```

## Features

### Storefront

- **Finding things:**
  - Search with best matches first.
  - Filters for category, type, size in stock, colour and price; sorting and paging.
  - Sold-out and nearly-gone sizes are marked.
- **Product pages:**
  - Photos and details (material, fit, care).
  - A size guide and a fit summary drawn from reviews.
  - Star ratings and reviews from verified buyers.
  - "Frequently bought together" and recently viewed products.
- **Cart and checkout:**
  - The cart is kept in the browser before signing in and merged into the account afterwards.
  - Discount codes and saved delivery addresses.
  - A UPI-first checkout: Razorpay for UPI, cards and net banking, Stripe for cards, or cash on delivery.
- **Accounts:**
  - Email confirmation before the first order, and password reset by email.
  - A profile with saved addresses, plus a wishlist.
  - An in-app notification inbox for order updates, new arrivals and changes to saved products.
- **After buying:**
  - An order timeline.
  - Cancel until the order ships; paid orders are refunded automatically.
  - Ask for a return within 7 days of delivery.
  - Emails at every step: placed, shipped, out for delivery, delivered, cancelled, returned, refunded.

### Admin panel

- **Dashboard:**
  - Sales by day.
  - Best sellers, order statuses, payment methods, discount codes, reviews and low stock.
  - Every figure is compared with the previous 7, 30 or 90 days.
  - Whether emails are going out, with the last failure and a **Send test** button.
- **Orders:**
  - Search, payment and date filters, and paging.
  - Move orders through packing, shipping and delivery, or cancel one with a reason the customer sees.
- **Returns and refunds:**
  - A queue to approve or reject return requests.
  - Retry a refund the payment provider refused, or record a cash refund.
- **Products:**
  - Add and edit products with up to four images and stock per size.
- **Discount codes:** each code's orders, discount given and sales.
- **Reviews:** hide or show, reply as the store, delete.
- **Alerts:** menu badges and an inbox for new orders, cancellations, return requests and failed refunds.

### Live updates

While either app is open, changes arrive over Socket.io as they happen:
- A shopper sees their order move to Shipped without reloading.
- The admin sees new orders, cancellations and return requests appear.
- Badges and dashboard figures update in place.

Each connection signs in with the user's login token and joins only its own channel. Without a live connection, both apps check every 60 seconds.

### AI stylist

"Ask our stylist" opens a chat that suggests outfits from the shop ("something for a summer wedding under ₹3,000") and answers with product cards.

- Gemini gets two read-only tools: a catalogue search (category, type, size in stock, price, words) and a "show these products" tool. It can only recommend real products in stock.
- Answers stream as they are written. Shoppers can stop an answer, and the chat survives page changes.
- It is off until an API key is configured (see [Turning on the AI stylist](#turning-on-the-ai-stylist)).

### Installable app (PWA)

- Shoppers can install the storefront from the browser or the "Install the app" button in the footer.
- Offline, it still opens with the pages and catalogue it has seen, and a bar says the connection is gone.
- Carts, orders and accounts are never stored offline.

## Security and reliability

**Money and stock**
- Order totals are calculated on the server from database prices; prices sent by the browser are ignored.
- Stock can't be oversold. Each order takes its items with one conditional update per size, and a failed or cancelled online payment puts them back.
- Payments are confirmed with Stripe or Razorpay themselves (session lookup, HMAC signature check), never from a URL flag. Signed webhooks record payments even when the shopper closes the tab.
- Paying, cancelling, refunding and deciding a return are each a single conditional update. A double click or a repeated webhook can't refund twice or restock twice.
- Online orders left unpaid for 30 minutes are removed and their stock returned. A payment that arrives for a removed order is refunded automatically.

**Accounts**
- Passwords are hashed with bcrypt.
- Login tokens expire after 7 days for customers and 12 hours for the admin.
- Changing or resetting a password signs out every other session.
- Reset and confirmation links are single-use and expire after 1 hour and 24 hours respectively. Only a SHA-256 hash of each link's token is stored.
- Asking for a reset gives the same answer whether or not the email has an account.

**The API**
- Every request body is validated with zod, and unknown fields are dropped.
- Requests are rate limited. A refusal returns HTTP 429 with the time to wait. Limits apply to:
  - sign-in attempts, per email and per address;
  - new accounts;
  - password reset and confirmation emails, per address and per inbox;
  - orders, discount codes and reviews, per account;
  - the stylist, per shopper;
  - all API requests: 300 a minute per address.
- Only the storefront and admin may call the API from a browser (`CORS_ORIGINS`).
- Responses carry security headers (helmet), and request bodies are capped at 100 KB.
- The admin password is compared in constant time.

**The apps**
- Production builds carry a Content Security Policy that only runs the site's own scripts (plus Razorpay's checkout). An injected script can't load, so it can't read the login token.
- Static hosting adds anti-framing, no-sniffing and referrer headers.

**Running it**
- In production, the API refuses to start with a weak `JWT_SECRET` or admin password, or without `CORS_ORIGINS`. It also warns about half-configured features.
- `/health` reports the server and database status.
- On redeploys it shuts down gracefully, finishing requests in progress.

## Getting started

**You need:**
- Node.js 20.19 or later.
- A MongoDB database (the [Atlas](https://www.mongodb.com/atlas) free tier works).
- A [Cloudinary](https://cloudinary.com) account.
- A [Stripe](https://stripe.com) test key.
- An email service with a verified sender domain ([useSend](https://usesend.com) or Resend, or SMTP) to deliver account verification and password reset emails.

Razorpay and the Google Gemini API are optional.

```bash
git clone https://github.com/mavihs13/E-commerce.git
cd E-commerce

# 1. API
cd Backend
cp .env.example .env      # fill in MONGODB_URL, JWT_SECRET, admin credentials, Cloudinary and email settings
npm install
npm run server            # http://localhost:4004 (restarts on changes)

# 2. Storefront, in a new terminal
cd frontend
cp .env.example .env
npm install
npm run dev               # http://localhost:5173

# 3. Admin panel, in a new terminal
cd admin
cp .env.example .env
npm install
npm run dev               # http://localhost:5174, sign in with ADMIN_EMAIL and ADMIN_PASSWORD
```

Add products from the admin panel (Add product), then shop from the storefront. Configure useSend, Resend or SMTP in `Backend/.env` to receive verification and password reset links locally. Email links are not printed to logs.

| Folder | Scripts |
|---|---|
| `Backend/` | `npm start` (production), `npm run server` (development), `npm test`, `npm run lint`, `npm run email:test -- you@example.com`, `npm run migrate:sizes` |
| `frontend/`, `admin/` | `npm run dev`, `npm run build`, `npm run preview`, `npm run lint` |
| `e2e/` | `npm test`, `npm run report` |

## Configuration

### API (`Backend/.env`)

See [`Backend/.env.example`](Backend/.env.example) for a commented template.

**Required**

| Variable | What it is |
|---|---|
| `MONGODB_URL` | Connection string without a database name (options such as `?retryWrites=true` are fine) |
| `JWT_SECRET` | Long random string that signs login tokens; 32+ characters in production |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin panel login; the password needs 12+ characters in production |
| `CLOUDINARY_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY` | Where product images are stored |
| `CORS_ORIGINS` | Production only: the storefront and admin addresses, comma-separated. `*` matches one part of a host name (`https://my-shop-*.vercel.app`). Empty allows every site, which only development accepts. |

**Server**

| Variable | What it is |
|---|---|
| `NODE_ENV` | `production` on the live server: turns on the startup checks and trusts the host's proxy |
| `PORT` | Default `4004` |
| `MONGODB_DB` | Database name, default `e-commerce` |
| `STORE_URL` | The storefront's address, for links in emails (default `http://localhost:5173`) |
| `STORE_TIMEZONE` | Time zone the dashboard counts days in (default `Asia/Kolkata`) |
| `TRUST_PROXY` | Number of proxies in front of the API, so limits count real visitor addresses (default 1 in production, 0 otherwise) |
| `RATE_LIMITS`, `API_RATE_LIMIT` | `RATE_LIMITS=off` turns the limits off (local load testing only); `API_RATE_LIMIT` is requests per minute per address (default 300) |
| `CRON_SECRET` | Only on hosts that don't keep the server running, such as Vercel (see [unpaid orders](#unpaid-orders)) |

**Payments, email and the stylist** (all optional)

| Variable | What it is |
|---|---|
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe key (`sk_test_...` for testing) and webhook signing secret (`whsec_...`) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay keys and the webhook secret you choose; without keys, checkout says Razorpay isn't set up |
| `EMAIL_FROM` | The sender for every email, on a domain verified with your email service, e.g. `Z-Collections <no-reply@your-domain.com>` (`MAIL_FROM` also works) |
| `USESEND_API_KEY`, `USESEND_URL` | Sends email through [useSend](#email), the open-source option; `USESEND_URL` only for a self-hosted useSend |
| `RESEND_API_KEY` | Sends email through [Resend](#email) instead |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Any SMTP service instead (Brevo, Gmail…). Not on Render's free plan, which blocks mail ports. |
| `EMAIL_PROVIDER` | `usesend`, `resend` or `smtp`, only needed when more than one is set up. These keys are server-only. |
| `GOOGLE_API_KEY` | Google AI Studio API key; turns on the AI stylist |
| `STYLIST_ENABLED` | Set to `false` to disable the stylist even when a key is configured |
| `STYLIST_MODEL`, `STYLIST_LIMIT` | Gemini model (default `gemini-3.8-flash`) and messages per shopper per hour (default 30) |

### Storefront and admin (`frontend/.env`, `admin/.env`)

| Variable | What it is |
|---|---|
| `VITE_BACKEND_URL` | The API's address, e.g. `http://localhost:4004`. It is built into the app and its Content Security Policy, so changing it needs a rebuild. |
| `VITE_LIVE_UPDATES` | `false` when the API runs somewhere that can't keep connections open (such as Vercel); the apps then check every 60 seconds |

## Payments, email and the AI stylist

### Payment webhooks

Without webhooks, a payment is only recorded when the shopper comes back to the store after paying. Webhooks record it either way.

- **Stripe:**
  1. Go to Dashboard → Developers → Webhooks and add the endpoint `https://<your-api>/api/webhook/stripe`.
  2. Select the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` and `refund.updated`.
  3. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
  4. Locally, `stripe listen --forward-to localhost:4004/api/webhook/stripe` prints a secret to use instead.
- **Razorpay:**
  1. Go to Dashboard → Settings → Webhooks and add `https://<your-api>/api/webhook/razorpay`.
  2. Select the events `order.paid`, `refund.processed` and `refund.failed`, and choose a secret.
  3. Put the same secret in `RAZORPAY_WEBHOOK_SECRET`.

Each webhook answers 503 until its secret is set.

**Test payments:**
- **Stripe:** card `4242 4242 4242 4242`, any future expiry date, any CVC.
- **Razorpay:** use test-mode keys; the checkout window offers test UPI and card options.

### Unpaid orders

When the API runs as a normal server, every 5 minutes it:
1. finds online orders left unpaid for 30 minutes;
2. asks Stripe or Razorpay whether they were paid after all;
3. removes the rest and returns their stock.

On Vercel the server doesn't keep running, so set `CRON_SECRET` instead. Then have a scheduler (Vercel Cron, cron-job.org…) call `GET /api/cron/expire-orders` every 5–15 minutes, with the header `Authorization: Bearer <CRON_SECRET>`.

### Email

The store sends:
- account emails: email confirmation and password reset;
- order emails: placed, shipped, out for delivery, delivered, cancelled, returned, refunded.

New customers must verify their email before they can sign in. Links expire after 24 hours. If a link expires, the storefront verification page lets the customer request another; resend requests are rate limited and return a generic response.

Set up one email service. useSend and Resend send over HTTPS, so they work on hosts that block mail ports, Render's free plan among them. Keep their keys on the server; never add them to either Vercel project.
- **useSend** ([usesend.com](https://usesend.com)), an open-source email platform ([GitHub](https://github.com/usesend/usesend)):
  1. Sign up at [app.usesend.com](https://app.usesend.com), or [host useSend yourself](https://docs.usesend.com/self-hosting/overview) and set `USESEND_URL` to its address.
  2. Under Domains, add your domain and create the DNS records it lists; wait until it shows as verified.
  3. Under Developer settings, create an API key and set it as `USESEND_API_KEY`.
- **Resend** ([resend.com](https://resend.com)): verify your sending domain, then set `RESEND_API_KEY`.
- **SMTP:** set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASS`.

Then set `EMAIL_FROM` to an address on the verified domain, e.g. `Z-Collections <no-reply@your-domain.com>`. Check the setup with `npm run email:test -- you@example.com`, or with **Send test** on the admin dashboard.

How sending behaves:
- **No waiting:** emails go out in the background, so signing up or ordering never waits on the mail service. Every attempt gives up after 15 seconds.
- **Retries:** a busy or unreachable useSend gets one more try, with an idempotency key so the shopper never gets the email twice.
- **Failures:** a failed email never undoes the order or sign-up. The server log says why it failed, and the admin dashboard shows the last failure until an email goes out again.
- **Privacy:** email links and addresses are never written to the log.
- **Startup:** the log says where emails go, and the server won't start with a key but no `EMAIL_FROM`.

To test locally, start the backend with MongoDB and an email service configured, then run the storefront with `VITE_BACKEND_URL=http://localhost:4004`. Register using an inbox you can access, open the verification link, and then sign in. To test resend, use an expired or previously used verification link and submit the email address on the verification page.

### Turning on the AI stylist

The stylist stays hidden until the API has a Google Gemini API key. Create one in [Google AI Studio](https://aistudio.google.com/apikey) and set `GOOGLE_API_KEY` in `Backend/.env` locally or in the backend deployment's environment. Keep the key on the server; never add it to frontend environment variables or commit it.

How it works:
- **Model:** Gemini 3.8 Flash by default; set `STYLIST_MODEL` to choose another supported model. Each reply takes a few model calls (search, show, answer), and the API log prints token counts.
- **Read-only access:** the model can only read the catalogue. Every tool input is validated, and the product cards are built from the database, not from the model's text.
- **Limits:** each shopper (or address, for guests) can send 30 messages an hour. Only the latest 20 messages of a chat are sent, and leaving the page stops the answer being generated.

### Live updates

The API serves Socket.io on the same port as the REST routes. The server only sends small "this changed" events, and the apps fetch the details through the normal API, so nothing new is exposed. This needs a server that stays running (locally, or on Render or Railway).

## Testing

```bash
cd Backend
npm test        # API tests against an in-memory MongoDB
npm run lint
```

The storefront and admin have `npm run lint` and `npm run build`.

The **end-to-end tests** in [`e2e/`](e2e/) build both apps for production. They run them in Chromium against a test API with an in-memory database, and check that:
- a shopper signs in, orders with cash on delivery, the admin ships the order, and the shopper's open orders page updates live;
- too many sign-ins are refused with a clear message;
- the API answers its health check with security headers.

Any console error or Content Security Policy violation fails a test.

```bash
cd e2e
npm install
npx playwright install chromium   # once; or set E2E_CHANNEL=chrome to use your installed Chrome
npm test
```

GitHub Actions runs everything on each push and pull request: API tests and lint, lint and build for both apps, and the end-to-end tests ([workflow](.github/workflows/ci.yml)).

## Deployment

The API runs on [Render](https://render.com) as a long-running server, which live updates and the stylist's streamed answers need. The storefront and admin panel are static sites on [Vercel](https://vercel.com).

1. **Database:** create a MongoDB Atlas cluster and a database user, and allow access from anywhere (`0.0.0.0/0`, since Render's addresses change).
2. **Storefront and admin on Vercel:**
   - Create two Vercel projects from this repository: set Root Directory to `frontend` for the storefront and `admin` for the dashboard. Both use `npm run build` and `dist` as the output directory.
   - In each project's Environment Variables, set `VITE_BACKEND_URL` to the planned Render address (`https://z-collections-api.onrender.com`, based on the service name in `render.yaml`) before building. This is a public API URL, not a secret. The apps can build before the API is live; API requests will work once Render is running.
   - The Vercel configs add SPA route rewrites, security headers and long caching for built files: [`frontend/vercel.json`](frontend/vercel.json) and [`admin/vercel.json`](admin/vercel.json).
3. **API on Render:**
   - Choose New → Blueprint and pick this repository.
   - [`render.yaml`](render.yaml) sets up the `Backend/` service: Singapore region, `/health` checks, `NODE_ENV=production` and a generated `JWT_SECRET`.
   - The Blueprint includes the production `CORS_ORIGINS` and `STORE_URL` values. In Render's environment settings, add `USESEND_API_KEY` (or `RESEND_API_KEY`) and `EMAIL_FROM`, using a sender address on a domain verified with that service ([email setup](#email)).
   - Save the environment values and deploy the latest backend revision. Changing Render environment variables requires a new deployment.
   - The Blueprint uses the `starter` plan; the free plan sleeps after 15 idle minutes. If you change the Render service name, update `VITE_BACKEND_URL` in both Vercel projects and redeploy them.
4. **Payments:** point the [webhooks](#payment-webhooks) at `https://<service>.onrender.com/api/webhook/stripe` and `/api/webhook/razorpay`, and set their secrets. Switch to live keys after a test order end to end.
5. **Check:** `https://<service>.onrender.com/health` should answer `{"status":"ok","database":true}`. The Render log lists any setting still missing. Use the storefront and admin URLs to verify product loading, sign-in, and checkout before switching payment keys to live mode. On the admin dashboard, **Send test** confirms that emails go out.

**Other hosts:** use the [`Dockerfile`](Backend/Dockerfile) (`docker build -t z-collections-api Backend`) with the same variables, and set `TRUST_PROXY` to the number of proxies in front.

**Several API servers:** rate-limit counts are kept in memory, which suits one server. To run several, give the limiters a shared store such as [rate-limit-redis](https://www.npmjs.com/package/rate-limit-redis), and give Socket.io the Redis adapter.

## API reference

All endpoints are under `/api`.

- **Authentication:** customer routes need a `token` header from login; admin routes need the admin token.
- **Responses:** they look like `{ success, message, ... }`.
- **Rate limits:** a refused request gets HTTP 429 with `{ success: false, rateLimited: true, message }`, plus `Retry-After` and `RateLimit` headers.
- **Health:** `GET /health` (outside `/api`) reports the server and database status.

**Accounts**

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/user/register`, `/user/login` | anyone | Create an account / sign in |
| POST | `/user/admin` | anyone | Admin sign-in |
| POST | `/user/forgot-password`, `/user/reset-password` | anyone | Email a reset link / set a new password with it |
| POST | `/user/verify-email` | anyone | Confirm an email with the emailed link |
| POST | `/user/resend-verification` | customer | Send the confirmation link again |
| POST | `/user/profile`, `/user/profile/update`, `/user/change-password` | customer | Account details, name, password |
| POST | `/user/address/add`, `/address/update`, `/address/remove`, `/address/default` | customer | Saved addresses (up to 10; the first is the default) |
| POST | `/user/wishlist/add`, `/user/wishlist/remove` | customer | Wishlist (product ids come with the profile) |

**Catalogue, cart and reviews**

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/product/list` | anyone | Products: all, or searched, filtered and paged (see below) |
| GET | `/product/filters` | anyone | Colours, sizes and price range on offer |
| GET | `/product/together` | anyone | Products often bought with this one |
| POST | `/product/single` | anyone | One product |
| POST | `/product/add`, `/product/update`, `/product/remove` | admin | Add / edit (multipart, up to 4 images) / remove |
| POST | `/cart/get`, `/cart/add`, `/cart/update` | customer | Read and change the saved cart |
| POST | `/cart/merge` | customer | Add the pre-login cart to the saved one (within stock) |
| GET | `/review/list` | anyone | A product's visible reviews, sorted and paged, with a rating summary |
| POST | `/review/mine`, `/review/save`, `/review/remove` | customer | Their review of a product they bought |
| POST | `/review/admin/list`, `/admin/hide`, `/admin/reply`, `/admin/remove` | admin | Moderate reviews |
| GET | `/coupon/offers` | anyone | Public discount codes |
| POST | `/coupon/apply` | customer | Check a code against the cart |
| POST | `/coupon/list`, `/add`, `/update`, `/edit`, `/remove` | admin | Manage codes, with orders, discount given and sales per code |

**Orders and payments**

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/order/place` | customer | Cash-on-delivery order (this and the next two need a confirmed email) |
| POST | `/order/stripe`, `/order/verifyStripe` | customer | Stripe checkout and confirmation |
| POST | `/order/razorpay`, `/order/verifyRazorpay` | customer | Razorpay checkout and confirmation |
| POST | `/order/userorders` | customer | Their orders, with what can be done with each (`canCancel`, `canReturn`, `returnBy`) |
| POST | `/order/cancel` | customer | Cancel before shipping; paid orders are refunded |
| POST | `/order/return` | customer | Ask to return a delivered order (within 7 days) |
| POST | `/order/list`, `/order/status` | admin | Orders with filters and paging / move an order to its next step |
| POST | `/order/admin-cancel` | admin | Cancel with a reason shown to the customer |
| POST | `/order/return/decide` | admin | Approve (restock and refund) or reject a return |
| POST | `/order/refund` | admin | Retry a failed refund, or record a cash refund |
| POST | `/webhook/stripe`, `/webhook/razorpay` | payment provider | Signed payment and refund events |
| GET | `/cron/expire-orders` | scheduler | Remove unpaid online orders (needs `CRON_SECRET`) |

**Admin, notifications and the stylist**

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/admin/stats` | admin | Dashboard figures for the last 7, 30 or 90 days |
| POST | `/admin/attention` | admin | Badge counts: orders to send, returns and refunds waiting |
| POST | `/admin/email`, `/admin/email/test` | admin | How emails are sent and the last failure / send a test email `{ to }` |
| POST | `/notification/list`, `/unread`, `/read`, `/read-all`, `/remove` | customer | The customer's notification inbox |
| POST | `/admin-notification/list`, `/unread`, `/read`, `/read-all`, `/remove` | admin | The shared admin inbox |
| GET | `/stylist/status` | anyone | Whether the stylist is on |
| POST | `/stylist/chat` | anyone (rate limited) | Send the chat so far; the answer streams back as server-sent events: `status`, `text`, `products`, then `done` or `error` |

**Live updates:** connect to the API's address with Socket.io and `auth: { token }`. The server sends three events:
- `order`: `{ orderId, removed }`;
- `notification`: the new message;
- `notifications:changed`: read or dismissed elsewhere.

**Product list parameters** for `GET /api/product/list` (all optional):

| Parameter | Example | Meaning |
|---|---|---|
| `q` | `q=linen shirt` | Search name, colour, material and description, best matches first; a half-typed word matches part of a name |
| `category`, `subCategory`, `color` | `category=Men,Women` | Any of these values |
| `size` | `size=M,L` | Has one of these sizes **in stock** |
| `minPrice`, `maxPrice` | `minPrice=500` | Price range |
| `bestSeller`, `inStock` | `inStock=true` | Only best sellers / only products with stock |
| `sort` | `sort=price-asc` | `relevant`, `newest`, `price-asc` or `price-desc` |
| `page`, `limit` | `page=2&limit=12` | One page (limit up to 48); adds `total`, `page` and `pages` to the response |

Without `page` or `limit`, every matching product is returned.

## Project structure

```
Backend/
  app.js            Express app: security middleware, routes, error handling (used by the tests)
  Server.js         Checks the settings, connects MongoDB and Cloudinary, starts the server, shuts down cleanly
  config/           Database, Cloudinary, allowed sites (cors.js), startup checks (env.js)
  controllers/      Route handlers
  middleware/       Sign-in checks, validation, uploads, rate limits, errors
  models/           Mongoose schemas
  routes/           Route definitions
  services/         Order actions, notifications, live updates (realtime.js), the AI stylist (stylist.js)
  utils/            Pricing, order statuses, stock, payments, emails, Cloudinary helpers
  validation/       zod request schemas
  scripts/          migrate-sizes.js, and the end-to-end test API (e2e-server.js)
  tests/            Vitest + Supertest API tests
  Dockerfile        Container image for hosts other than Render
frontend/src/       Storefront: pages/, Components/ (Stylist, AppStatus…), Context/ShopContext.jsx (shared state)
admin/src/          Admin panel: pages/ (Dashboard, Orders, Returns, Products, Coupons, Reviews, Notifications), components/
e2e/                Playwright end-to-end tests
docs/screenshots/   Images used in this README
render.yaml         Render Blueprint for the API
```

## Upgrading a database from v1

v1 stored sizes as a plain list (`["S", "M"]`); v2 keeps a stock count per size. Products that haven't been converted show no sizes, and the API warns about them when it starts. Convert them once:

```bash
cd Backend
npm run migrate:sizes -- --dry-run     # see what would change
npm run migrate:sizes -- --stock=10    # convert, giving every size 10 in stock
```

Then set the real stock for each product from the admin panel (Products → Edit). Customer accounts need no conversion: accounts from before v2 count as having a confirmed email.
