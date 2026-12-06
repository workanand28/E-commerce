import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, adminToken } from "./helpers.js";

const resend = vi.hoisted(() => ({
    constructor: vi.fn(),
    send: vi.fn(),
}));

vi.mock("resend", () => ({
    Resend: class {
        constructor(apiKey) {
            resend.constructor(apiKey);
            this.emails = { send: resend.send };
        }
    },
}));

import {
    emailProvider,
    emailSettingErrors,
    emailStatus,
    emailsInFlight,
    sendEmail,
    sendLater,
    sendVerificationEmail,
} from "../utils/email.js";
import { checkEnv } from "../config/env.js";

const MESSAGE = { to: "shopper@test.com", subject: "Hello", text: "Hi there", html: "<p>Hi there</p>" };
const USESEND = { USESEND_API_KEY: "us_test_key", EMAIL_FROM: "Z-Collections <orders@shop.test>" };

const useEnv = (values) => {
    for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
};

// A stand-in for useSend's API: each call takes the next answer from the list
const fakeUseSend = (...answers) => {
    const fetch = vi.fn(async () => {
        const answer = answers.length > 1 ? answers.shift() : answers[0];
        if (answer instanceof Error) throw answer;
        return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 });
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
};
const sentBody = (fetch, call = 0) => JSON.parse(fetch.mock.calls[call][1].body);

beforeEach(() => {
    // Start from "nothing set up", whatever the machine's own settings are
    useEnv({
        EMAIL_PROVIDER: "",
        USESEND_API_KEY: "",
        USESEND_URL: "",
        RESEND_API_KEY: "",
        SMTP_HOST: "",
        EMAIL_FROM: "",
        MAIL_FROM: "",
        SMTP_USER: "",
    });
    resend.constructor.mockClear();
    resend.send.mockReset().mockResolvedValue({ data: { id: "email-id" }, error: null });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("choosing how emails are sent", () => {
    it("uses useSend, Resend or SMTP, whichever is set up, or EMAIL_PROVIDER's choice", () => {
        expect(emailProvider({ USESEND_API_KEY: "us_1", RESEND_API_KEY: "re_1", SMTP_HOST: "smtp.test" })).toBe("usesend");
        expect(emailProvider({ RESEND_API_KEY: "re_1", SMTP_HOST: "smtp.test" })).toBe("resend");
        expect(emailProvider({ SMTP_HOST: "smtp.test" })).toBe("smtp");
        expect(emailProvider({})).toBe("none");
        expect(emailProvider({ EMAIL_PROVIDER: "Resend", USESEND_API_KEY: "us_1", RESEND_API_KEY: "re_1" })).toBe("resend");
    });

    it("stops the server when the email settings can't work", () => {
        expect(emailSettingErrors({ USESEND_API_KEY: "us_1" })).toEqual(["EMAIL_FROM must be set when USESEND_API_KEY is configured"]);
        expect(emailSettingErrors({ RESEND_API_KEY: "re_1", EMAIL_FROM: " " })).toEqual(["EMAIL_FROM must be set when RESEND_API_KEY is configured"]);
        expect(emailSettingErrors({ EMAIL_PROVIDER: "postmark" })[0]).toMatch(/must be usesend, resend or smtp/);
        expect(emailSettingErrors({ EMAIL_PROVIDER: "usesend", EMAIL_FROM: "a@b.test" })).toEqual([
            "EMAIL_PROVIDER is usesend but USESEND_API_KEY is not set",
        ]);
        expect(emailSettingErrors({ ...USESEND, USESEND_URL: "mail.my-shop.test" })[0]).toMatch(/USESEND_URL/);
        // The older MAIL_FROM name still works
        expect(emailSettingErrors({ USESEND_API_KEY: "us_1", MAIL_FROM: "a@b.test" })).toEqual([]);
        expect(emailSettingErrors({ SMTP_HOST: "smtp.test", SMTP_USER: "me@b.test" })).toEqual([]);
        expect(emailSettingErrors({})).toEqual([]);

        const base = { MONGODB_URL: "mongodb://x", JWT_SECRET: "s", ADMIN_EMAIL: "a@b.test", ADMIN_PASSWORD: "p" };
        expect(checkEnv({ ...base, USESEND_API_KEY: "us_1" }).errors).toHaveLength(1);
    });

    it("fails clearly when no service is set up, and never logs the email", async () => {
        useEnv({ NODE_ENV: "development" });
        const info = vi.spyOn(console, "info");
        await expect(sendEmail(MESSAGE)).rejects.toThrow(/^Email is not configured/);
        expect(info).not.toHaveBeenCalled();
        expect(emailStatus().sending).toBe(false);
    });
});

describe("Resend email delivery", () => {
    beforeEach(() => useEnv({ RESEND_API_KEY: "test-resend-key", EMAIL_FROM: "Z-Collections <no-reply@example.com>" }));

    it("sends a verification email with the storefront link and configured sender", async () => {
        await sendVerificationEmail(
            { name: "Asha", email: "asha@example.com" },
            "a".repeat(64),
        );

        expect(resend.constructor).toHaveBeenCalledWith("test-resend-key");
        expect(resend.send).toHaveBeenCalledWith(expect.objectContaining({
            from: "Z-Collections <no-reply@example.com>",
            to: "asha@example.com",
            subject: "Confirm your email",
            html: expect.stringContaining("http://localhost:5173/verify-email/" + "a".repeat(64)),
            text: expect.stringContaining("http://localhost:5173/verify-email/" + "a".repeat(64)),
        }));
    });

    it("surfaces Resend API errors to the caller", async () => {
        resend.send.mockResolvedValue({ data: null, error: { message: "Sender domain is not verified" } });

        await expect(sendEmail({
            to: "asha@example.com",
            subject: "Test",
            text: "Test",
            html: "<p>Test</p>",
        })).rejects.toThrow("Resend could not send the email: Sender domain is not verified");
        expect(emailStatus().lastError.message).toMatch(/Sender domain is not verified/);
    });
});

describe("sending through useSend", () => {
    beforeEach(() => useEnv(USESEND));

    it("posts the email to useSend's API with the key and the sender", async () => {
        const fetch = fakeUseSend({ body: { emailId: "em_123" } });
        const result = await sendEmail(MESSAGE);

        expect(result).toEqual({ id: "em_123" });
        const [url, request] = fetch.mock.calls[0];
        expect(url).toBe("https://app.usesend.com/api/v1/emails");
        expect(request.method).toBe("POST");
        expect(request.headers.Authorization).toBe("Bearer us_test_key");
        expect(request.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
        expect(sentBody(fetch)).toEqual({ from: USESEND.EMAIL_FROM, ...MESSAGE });
        expect(resend.send).not.toHaveBeenCalled();
        expect(emailStatus().lastSentAt).toBeInstanceOf(Date);
        expect(emailStatus().lastError).toBeNull();
    });

    it("uses your own useSend when USESEND_URL is set", async () => {
        useEnv({ USESEND_URL: "https://mail.my-shop.test/" });
        const fetch = fakeUseSend({ body: { emailId: "em_1" } });
        await sendEmail(MESSAGE);
        expect(fetch.mock.calls[0][0]).toBe("https://mail.my-shop.test/api/v1/emails");
    });

    it("explains a refused email and doesn't retry it", async () => {
        const fetch = fakeUseSend({ status: 403, body: { error: { code: "FORBIDDEN", message: "Domain not verified" } } });
        await expect(sendEmail(MESSAGE)).rejects.toThrow(
            "useSend refused the email (HTTP 403: Domain not verified). Check USESEND_API_KEY, and that EMAIL_FROM uses a domain verified in useSend.",
        );
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(emailStatus().lastError).toMatchObject({ subject: "Hello", message: expect.stringMatching(/Domain not verified/) });
    });

    it("tries once more when useSend is busy, with the same key so only one email goes out", async () => {
        const fetch = fakeUseSend({ status: 503, body: { message: "Try later" } }, { body: { emailId: "em_2" } });
        expect(await sendEmail(MESSAGE)).toEqual({ id: "em_2" });
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(fetch.mock.calls[1][1].headers["Idempotency-Key"]).toBe(fetch.mock.calls[0][1].headers["Idempotency-Key"]);
    });

    it("says so when useSend can't be reached", async () => {
        const fetch = fakeUseSend(new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }));
        await expect(sendEmail(MESSAGE)).rejects.toThrow("useSend couldn't be reached (ENOTFOUND)");
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});

describe("sending in the background", () => {
    it("returns at once and logs a failed email with its reason", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        let finish;
        const send = vi.fn(() => new Promise((resolve, reject) => { finish = reject; }));

        sendLater("test email", send);
        expect(send).toHaveBeenCalledTimes(1);

        finish(new Error("useSend refused the email"));
        await emailsInFlight();
        expect(error).toHaveBeenCalledWith("Email not sent (test email): useSend refused the email");
    });

    it("doesn't make a new shopper wait for a slow email service", async () => {
        useEnv(USESEND);
        let answer;
        vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { answer = resolve; })));

        const res = await api().post("/api/user/register").send({ name: "Asha", email: "slow-mail@test.com", password: "password-123" });
        expect(res.body.success).toBe(true);

        answer(new Response(JSON.stringify({ emailId: "em_3" })));
        await emailsInFlight();
        expect(sentBody(globalThis.fetch)).toMatchObject({ to: "slow-mail@test.com", subject: "Confirm your email" });
    });
});

describe("admin email check", () => {
    const admin = (path, body = {}) => api().post(`/api/admin/${path}`).set("token", adminToken()).send(body);

    it("is for the admin only", async () => {
        expect((await api().post("/api/admin/email").send({})).body.success).toBe(false);
    });

    it("shows how emails are sent", async () => {
        useEnv(USESEND);
        const res = await admin("email");
        expect(res.body.email).toMatchObject({
            provider: "usesend",
            service: "useSend (app.usesend.com)",
            from: USESEND.EMAIL_FROM,
            sending: true,
            adminEmail: "admin@test.com",
        });
    });

    it("sends a test email and reports the service's answer", async () => {
        useEnv(USESEND);
        const fetch = fakeUseSend({ body: { emailId: "em_4" } });
        const sent = await admin("email/test", { to: "owner@shop.test" });
        expect(sent.body).toMatchObject({ success: true, message: expect.stringMatching(/^Test email sent to owner@shop.test/) });
        expect(sentBody(fetch)).toMatchObject({ to: "owner@shop.test", subject: "Test email from Z-Collections" });

        fakeUseSend({ status: 401, body: { error: { message: "Invalid API key" } } });
        const refused = await admin("email/test", { to: "owner@shop.test" });
        expect(refused.body.success).toBe(false);
        expect(refused.body.message).toMatch(/HTTP 401: Invalid API key/);
        expect(refused.body.email.lastError.message).toMatch(/Invalid API key/);
    });

    it("says when no email service is set up", async () => {
        useEnv({ NODE_ENV: "development" });
        const res = await admin("email/test", { to: "owner@shop.test" });
        expect(res.body.success).toBe(false);
        expect(res.body.message).toMatch(/^Email is not configured/);
        expect((await admin("email/test", { to: "not-an-email" })).body.success).toBe(false);
    });
});
