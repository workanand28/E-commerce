import { randomUUID } from "node:crypto";
import { Resend } from "resend";
import nodemailer from "nodemailer";

// Sends the store's emails (account links and order updates) through one of:
// - useSend (https://usesend.com), an open-source email platform, over its HTTPS API.
//   Set USESEND_API_KEY, and USESEND_URL too if you run useSend yourself.
// - Resend (https://resend.com), over its HTTPS API: set RESEND_API_KEY.
// - any SMTP service: set SMTP_HOST (with SMTP_PORT, SMTP_USER, SMTP_PASS). Not on hosts
//   that block mail ports, such as Render's free plan.
// EMAIL_FROM is the sender. EMAIL_PROVIDER (usesend, resend or smtp) picks one when more
// than one is set up. With none, emails fail with a clear error; links are never logged.

const PROVIDERS = ["usesend", "resend", "smtp"];
const USESEND_CLOUD = "https://app.usesend.com";
// A mail service that doesn't answer within this time counts as failed
const TIMEOUT = 15_000;

export const emailProvider = (env = process.env) => {
    const chosen = env.EMAIL_PROVIDER?.trim().toLowerCase();
    if (chosen) return chosen;
    if (env.USESEND_API_KEY) return "usesend";
    if (env.RESEND_API_KEY) return "resend";
    if (env.SMTP_HOST) return "smtp";
    return "none";
};

const senderOf = (env, provider = emailProvider(env)) =>
    env.EMAIL_FROM?.trim() || env.MAIL_FROM?.trim() || (provider === "smtp" ? env.SMTP_USER || "" : "");
const smtpPort = (env) => Number(env.SMTP_PORT) || 587;
const useSendUrl = (env) => (env.USESEND_URL || USESEND_CLOUD).replace(/\/+$/, "");

// Settings that would stop every email from going out; checked when the server starts
export const emailSettingErrors = (env = process.env) => {
    const provider = emailProvider(env);
    if (provider === "none") return [];
    if (!PROVIDERS.includes(provider)) {
        return [`EMAIL_PROVIDER must be usesend, resend or smtp, not "${env.EMAIL_PROVIDER}"`];
    }
    const errors = [];
    const key = { usesend: "USESEND_API_KEY", resend: "RESEND_API_KEY" }[provider];
    if (key && !env[key]) errors.push(`EMAIL_PROVIDER is ${provider} but ${key} is not set`);
    if (provider === "smtp" && !env.SMTP_HOST) errors.push("EMAIL_PROVIDER is smtp but SMTP_HOST is not set");
    if (provider === "usesend" && env.USESEND_URL && !/^https?:\/\/[^/]/.test(env.USESEND_URL)) {
        errors.push("USESEND_URL must be the address of your useSend, starting with https://");
    }
    if (!senderOf(env, provider)) {
        errors.push(key ? `EMAIL_FROM must be set when ${key} is configured` : "EMAIL_FROM must be set to send email over SMTP");
    }
    return errors;
};

// Where emails go, in words, for the startup log and the admin dashboard
export const describeEmail = (env = process.env) => {
    const provider = emailProvider(env);
    if (provider === "usesend") return `useSend (${useSendUrl(env).replace(/^https?:\/\//, "")})`;
    if (provider === "resend") return "Resend";
    if (provider === "smtp") return `SMTP (${env.SMTP_HOST}:${smtpPort(env)})`;
    return "nowhere: no email service is set up";
};

// The last result, shown on the admin dashboard so a broken setup is noticed
const recent = { sentAt: null, error: null };

export const emailStatus = (env = process.env) => ({
    provider: emailProvider(env),
    service: describeEmail(env),
    from: senderOf(env),
    sending: emailProvider(env) !== "none",
    lastSentAt: recent.sentAt,
    lastError: recent.error,
});

const failure = (message, retry = false) => Object.assign(new Error(message), { retry });

// One request to useSend's API (https://docs.usesend.com/api-reference/emails/send-email)
const postToUseSend = async (message, idempotencyKey, env) => {
    let response;
    try {
        response = await fetch(`${useSendUrl(env)}/api/v1/emails`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${env.USESEND_API_KEY}`,
                "Content-Type": "application/json",
                "Idempotency-Key": idempotencyKey,
            },
            body: JSON.stringify(message),
            signal: AbortSignal.timeout(TIMEOUT),
        });
    } catch (error) {
        const reason =
            error.name === "TimeoutError"
                ? `didn't answer within ${TIMEOUT / 1000} seconds`
                : `couldn't be reached (${error.cause?.code || error.message})`;
        throw failure(`useSend ${reason}`, true);
    }
    const body = await response.json().catch(() => ({}));
    if (response.ok) return { id: body.emailId ?? null };

    const detail = body?.error?.message || body?.message || response.statusText;
    const hint =
        response.status === 401 || response.status === 403
            ? " Check USESEND_API_KEY, and that EMAIL_FROM uses a domain verified in useSend."
            : "";
    throw failure(`useSend refused the email (HTTP ${response.status}${detail ? `: ${detail}` : ""}).${hint}`, response.status === 429 || response.status >= 500);
};

// A busy or briefly unreachable service gets one more try. The same idempotency key
// makes that safe: useSend sends at most one email per key.
const sendWithUseSend = async (message, env) => {
    const key = randomUUID();
    try {
        return await postToUseSend(message, key, env);
    } catch (error) {
        if (!error.retry) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return postToUseSend(message, key, env);
    }
};

let resendClient = null;
let resendApiKey = null;

const getResend = (env) => {
    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) throw new Error("RESEND_API_KEY is not set");
    if (!resendClient || resendApiKey !== apiKey) {
        resendClient = new Resend(apiKey);
        resendApiKey = apiKey;
    }
    return resendClient;
};

const sendWithResend = async (message, env) => {
    const { data, error } = await getResend(env).emails.send(message);
    if (error) throw new Error(`Resend could not send the email: ${error.message}`);
    return { id: data?.id ?? null };
};

let transport = null;
let transportSettings = "";

const smtpTransport = (env) => {
    const port = smtpPort(env);
    const settings = [env.SMTP_HOST, port, env.SMTP_USER, env.SMTP_PASS].join("\n");
    if (!transport || settings !== transportSettings) {
        transport = nodemailer.createTransport({
            host: env.SMTP_HOST,
            port,
            // Port 465 uses TLS from the start; other ports upgrade with STARTTLS
            secure: port === 465,
            auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
            // Nodemailer would otherwise wait 2 minutes for a server that doesn't answer
            connectionTimeout: TIMEOUT,
            greetingTimeout: TIMEOUT,
            socketTimeout: TIMEOUT * 2,
        });
        transportSettings = settings;
    }
    return transport;
};

const sendWithSmtp = async (message, env) => {
    try {
        const info = await smtpTransport(env).sendMail(message);
        return { id: info.messageId ?? null };
    } catch (error) {
        let hint = "";
        if (error.code === "EAUTH") hint = " Check SMTP_USER and SMTP_PASS.";
        if (["ETIMEDOUT", "ECONNECTION", "ESOCKET"].includes(error.code)) {
            hint = " Some hosts block mail ports (Render's free plan does); useSend or Resend work there over HTTPS.";
        }
        throw failure(`The SMTP server ${env.SMTP_HOST}:${smtpPort(env)} didn't take the email: ${error.message}.${hint}`);
    }
};

const SENDERS = { usesend: sendWithUseSend, resend: sendWithResend, smtp: sendWithSmtp };

// Sends one email and resolves once the service has accepted it
export const sendEmail = async ({ to, subject, text, html }) => {
    const env = process.env;
    const provider = emailProvider(env);
    // Tests run without an email service
    if (provider === "none" && env.NODE_ENV === "test") return { id: null, skipped: true };

    try {
        if (provider === "none") {
            throw new Error("Email is not configured. Set USESEND_API_KEY or RESEND_API_KEY with EMAIL_FROM, or configure SMTP.");
        }
        const send = SENDERS[provider];
        if (!send) throw new Error(`Unknown EMAIL_PROVIDER "${provider}"`);
        const from = senderOf(env, provider);
        if (!from) throw new Error(emailSettingErrors(env).at(-1));
        const result = await send({ from, to, subject, text, html }, env);
        recent.sentAt = new Date();
        recent.error = null;
        return result;
    } catch (error) {
        recent.error = { at: new Date(), subject, message: error.message };
        throw error;
    }
};

const inFlight = new Set();

// Starts sending and returns at once, so nobody waits on the mail service to sign up,
// order or update an order. A failure is logged with its reason (never the email's
// content or address) and shown on the admin dashboard; it never undoes what triggered it.
export const sendLater = (label, send) => {
    const sending = (async () => send())()
        .catch((error) => console.error(`Email not sent (${label}): ${error.message}`))
        .finally(() => inFlight.delete(sending));
    inFlight.add(sending);
};

// Resolves when every email started with sendLater has finished (used on shutdown)
export const emailsInFlight = () => Promise.allSettled([...inFlight]);

// The storefront's address, used to build links in emails
export const storeUrl = () => (process.env.STORE_URL || "http://localhost:5173").replace(/\/+$/, "");

export const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

// A short email with one button. `lines` are plain text paragraphs.
export const layout = ({ heading, lines, buttonText, link, footer }) => {
    const text = [heading, "", ...lines, "", `${buttonText}: ${link}`, "", footer].join("\n");
    const html = `
<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#333">
  <h2 style="font-weight:normal">${escapeHtml(heading)}</h2>
  ${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n  ")}
  <p style="margin:28px 0"><a href="${escapeHtml(link)}" style="background:#000;color:#fff;padding:12px 24px;text-decoration:none">${escapeHtml(buttonText)}</a></p>
  <p style="font-size:12px;color:#888">${escapeHtml(footer)}</p>
</div>`;
    return { text, html };
};

export const sendPasswordResetEmail = (user, token) =>
    sendEmail({
        to: user.email,
        subject: "Reset your password",
        ...layout({
            heading: `Hi ${user.name},`,
            lines: [
                "Someone asked to reset the password for your account.",
                "The link below works once and expires in 1 hour.",
            ],
            buttonText: "Choose a new password",
            link: `${storeUrl()}/reset-password/${token}`,
            footer: "If you didn't ask for this, ignore this email; your password stays the same.",
        }),
    });

export const sendVerificationEmail = (user, token) =>
    sendEmail({
        to: user.email,
        subject: "Confirm your email",
        ...layout({
            heading: `Welcome, ${user.name}!`,
            lines: ["Confirm your email address so you can sign in and place orders.", "The link expires in 24 hours."],
            buttonText: "Confirm my email",
            link: `${storeUrl()}/verify-email/${token}`,
            footer: "If you didn't create an account, ignore this email.",
        }),
    });

// Proves the setup works, from the admin dashboard or `npm run email:test`
export const sendTestEmail = (to) =>
    sendEmail({
        to,
        subject: "Test email from Z-Collections",
        ...layout({
            heading: "Email is working",
            lines: [
                `This test was sent through ${describeEmail()}.`,
                "Account links and order updates will reach your shoppers the same way.",
            ],
            buttonText: "Open the store",
            link: storeUrl(),
            footer: "You're getting this because someone sent a test from the store's admin.",
        }),
    });
