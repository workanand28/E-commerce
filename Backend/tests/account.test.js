import { describe, it, expect, beforeEach, vi } from "vitest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import userModel from "../models/userModel.js";
import { hashToken } from "../utils/tokens.js";
import { api, registerUser, createProduct, address, cartItem } from "./helpers.js";

// Captures emails instead of sending them; the token is the second argument
const email = vi.hoisted(() => ({
    sendPasswordResetEmail: vi.fn(),
    sendVerificationEmail: vi.fn(),
}));
vi.mock("../utils/email.js", async (importOriginal) => ({ ...(await importOriginal()), ...email }));

const lastToken = (mock) => mock.mock.calls.at(-1)[1];
const post = (path, body = {}, token) => {
    const req = api().post(path);
    if (token) req.set("token", token);
    return req.send(body);
};
const login = (body) => post("/api/user/login", body);
const getCart = (token) => post("/api/cart/get", {}, token);
const profile = async (token) => (await post("/api/user/profile", {}, token)).body.profile;

beforeEach(() => {
    vi.clearAllMocks();
});

describe("forgot and reset password", () => {
    const forgot = (emailAddress) => post("/api/user/forgot-password", { email: emailAddress });
    const reset = (body) => post("/api/user/reset-password", body);

    it("gives the same answer whether or not the email has an account", async () => {
        const user = await registerUser();
        const known = await forgot(user.email);
        const unknown = await forgot("nobody@test.com");

        expect(known.body.success).toBe(true);
        expect(unknown.body).toEqual(known.body);
        expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    });

    it("stores only a hash of the token, with an expiry about an hour away", async () => {
        const user = await registerUser();
        await forgot(user.email);

        const token = lastToken(email.sendPasswordResetEmail);
        const saved = await userModel.findById(user.userId);
        expect(token).toMatch(/^[a-f\d]{64}$/);
        expect(saved.passwordResetToken).toBe(hashToken(token));
        expect(saved.passwordResetToken).not.toBe(token);
        const minutesLeft = (saved.passwordResetExpires - Date.now()) / 60000;
        expect(minutesLeft).toBeGreaterThan(59);
        expect(minutesLeft).toBeLessThanOrEqual(60);
    });

    it("finds the account whatever the capitals in the email", async () => {
        const user = await registerUser({ email: "mixed@test.com" });
        await forgot("MiXeD@Test.com");
        expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
        expect(email.sendPasswordResetEmail.mock.calls[0][0].email).toBe(user.email);
    });

    it("doesn't send a second email within a minute", async () => {
        const user = await registerUser();
        await forgot(user.email);
        await forgot(user.email);
        expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

        // A minute later another one is sent
        await userModel.updateOne({ _id: user.userId }, { passwordResetExpires: new Date(Date.now() + 58 * 60000) });
        await forgot(user.email);
        expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(2);
    });

    it("changes the password, logs out old sessions and logs this one in", async () => {
        const user = await registerUser();
        await forgot(user.email);

        const res = await reset({ token: lastToken(email.sendPasswordResetEmail), password: "new-password" });
        expect(res.body.success).toBe(true);

        expect((await login({ email: user.email, password: "new-password" })).body.success).toBe(true);
        expect((await login({ email: user.email, password: user.password })).body.success).toBe(false);

        // The token from before the reset no longer works; the new one does
        expect((await getCart(user.token)).body).toEqual({
            success: false,
            message: "Your password was changed. Login again.",
            authFailed: true,
        });
        expect((await getCart(res.body.token)).body.success).toBe(true);
    });

    it("works only once", async () => {
        const user = await registerUser();
        await forgot(user.email);
        const token = lastToken(email.sendPasswordResetEmail);

        await reset({ token, password: "new-password" });
        const again = await reset({ token, password: "other-password" });
        expect(again.body).toMatchObject({ success: false, message: expect.stringMatching(/invalid or has expired/) });
    });

    it("rejects an expired link", async () => {
        const user = await registerUser();
        await forgot(user.email);
        await userModel.updateOne({ _id: user.userId }, { passwordResetExpires: new Date(Date.now() - 1000) });

        const res = await reset({ token: lastToken(email.sendPasswordResetEmail), password: "new-password" });
        expect(res.body.success).toBe(false);
        expect((await login({ email: user.email, password: user.password })).body.success).toBe(true);
    });

    it("rejects a made-up token and a short password", async () => {
        const madeUp = await reset({ token: "a".repeat(64), password: "new-password" });
        expect(madeUp.body.success).toBe(false);

        const malformed = await reset({ token: "abc", password: "new-password" });
        expect(malformed.body).toEqual({ success: false, message: "token: This link is invalid" });

        const user = await registerUser();
        await forgot(user.email);
        const short = await reset({ token: lastToken(email.sendPasswordResetEmail), password: "123" });
        expect(short.body).toEqual({ success: false, message: "password: Password must be at least 6 characters" });
    });

    it("also confirms the email, since the link arrived there", async () => {
        const user = await registerUser({ verified: false });
        await forgot(user.email);
        await reset({ token: lastToken(email.sendPasswordResetEmail), password: "new-password" });

        expect((await userModel.findById(user.userId)).emailVerified).toBe(true);
    });
});

describe("email verification", () => {
    const verify = (token) => post("/api/user/verify-email", { token });
    let product;

    beforeEach(async () => {
        product = await createProduct();
    });

    const placeOrder = (token) =>
        post("/api/order/place", { items: [cartItem(product, "M", 1)], address }, token);

    it("emails a link when someone signs up and marks them unconfirmed", async () => {
        const user = await registerUser({ verified: false });
        expect(email.sendVerificationEmail).toHaveBeenCalledTimes(1);
        expect(email.sendVerificationEmail.mock.calls[0][0].email).toBe(user.email);
        expect((await profile(user.token)).emailVerified).toBe(false);
    });

    it("stores only the hash of the verification token and expires it after 24 hours", async () => {
        const user = await registerUser({ verified: false });
        const token = lastToken(email.sendVerificationEmail);
        const saved = await userModel.findById(user.userId);

        expect(token).toMatch(/^[a-f\d]{64}$/);
        expect(saved.emailVerifyToken).toBe(hashToken(token));
        expect(saved.emailVerifyToken).not.toBe(token);
        const hoursLeft = (saved.emailVerifyExpires - Date.now()) / 3600000;
        expect(hoursLeft).toBeGreaterThan(23.99);
        expect(hoursLeft).toBeLessThanOrEqual(24);
    });

    it("stops checkout until the email is confirmed", async () => {
        const user = await registerUser({ verified: false });

        const blocked = await placeOrder(user.token);
        expect(blocked.body).toMatchObject({ success: false, needsVerification: true });

        const res = await verify(lastToken(email.sendVerificationEmail));
        expect(res.body).toEqual({ success: true, message: "Email confirmed. Thank you!" });
        expect((await profile(user.token)).emailVerified).toBe(true);

        expect((await placeOrder(user.token)).body.success).toBe(true);
    });

    it("lets customers from before v2 check out without confirming", async () => {
        const user = await registerUser({ verified: false });
        await userModel.collection.updateOne(
            { _id: new mongoose.Types.ObjectId(user.userId) },
            { $unset: { emailVerified: 1, emailVerifyToken: 1, emailVerifyExpires: 1 } },
        );

        expect((await profile(user.token)).emailVerified).toBe(true);
        expect((await placeOrder(user.token)).body.success).toBe(true);
    });

    it("rejects an expired or reused link", async () => {
        const user = await registerUser({ verified: false });
        const token = lastToken(email.sendVerificationEmail);
        await userModel.updateOne({ _id: user.userId }, { emailVerifyExpires: new Date(Date.now() - 1000) });
        expect((await verify(token)).body.success).toBe(false);

        await userModel.updateOne({ _id: user.userId }, { emailVerifyExpires: new Date(Date.now() + 60000) });
        expect((await verify(token)).body.success).toBe(true);
        expect((await verify(token)).body.success).toBe(false);
    });

    it("sends a new link on request, at most once a minute", async () => {
        const user = await registerUser({ verified: false });
        const first = lastToken(email.sendVerificationEmail);

        const tooSoon = await post("/api/user/resend-verification", { email: user.email });
        expect(tooSoon.body).toEqual({
            success: true,
            message: "If an unverified account matches this email, a verification link will be sent. Check your inbox.",
        });
        expect(email.sendVerificationEmail).toHaveBeenCalledTimes(1);

        await userModel.updateOne({ _id: user.userId }, { emailVerifyExpires: new Date(Date.now() + 23 * 3600000) });
        const res = await post("/api/user/resend-verification", { email: user.email });
        expect(res.body).toEqual(tooSoon.body);

        // Only the newest link works
        const second = lastToken(email.sendVerificationEmail);
        expect(second).not.toBe(first);
        expect((await verify(first)).body.success).toBe(false);
        expect((await verify(second)).body.success).toBe(true);
    });

    it("does not reveal whether an address is registered or already verified", async () => {
        const user = await registerUser();
        const res = await post("/api/user/resend-verification", { email: user.email });
        const unknown = await post("/api/user/resend-verification", { email: "nobody@test.com" });
        expect(res.body).toEqual(unknown.body);
        expect(email.sendVerificationEmail).toHaveBeenCalledTimes(1); // only the sign-up email
    });
});

describe("email addresses ignore capitals", () => {
    it("stores new emails in lower case and logs in with any capitals", async () => {
        const res = await post("/api/user/register", { name: "Asha", email: "Asha@Test.COM", password: "secret123" });
        expect(res.body.success).toBe(true);
        const token = lastToken(email.sendVerificationEmail);
        expect((await post("/api/user/verify-email", { token })).body.success).toBe(true);

        expect((await login({ email: "ASHA@test.com", password: "secret123" })).body.success).toBe(true);
    });

    it("won't register the same email twice with different capitals", async () => {
        await registerUser({ email: "asha@test.com" });
        const res = await post("/api/user/register", { name: "Asha", email: "ASHA@test.com", password: "secret123" });
        expect(res.body).toEqual({
            success: true,
            message: "If this email can be registered, check your inbox for a verification link. If you already have an account, sign in or request another link.",
        });
        expect(await userModel.countDocuments({ email: "asha@test.com" })).toBe(1);
    });

    it("finds accounts from before v2 saved with capitals", async () => {
        const user = await registerUser();
        await userModel.collection.updateOne(
            { _id: new mongoose.Types.ObjectId(user.userId) },
            { $set: { email: "Old.Customer@Test.com" } },
        );
        expect((await login({ email: "old.customer@test.com", password: user.password })).body.success).toBe(true);
    });
});

describe("change password", () => {
    const change = (body, token) => post("/api/user/change-password", body, token);

    it("needs the current password", async () => {
        const user = await registerUser();
        const res = await change({ currentPassword: "wrong", newPassword: "new-password" }, user.token);
        expect(res.body).toEqual({ success: false, message: "Your current password is wrong" });
    });

    it("changes it, keeps this session with a new token and ends the others", async () => {
        const user = await registerUser();
        const res = await change({ currentPassword: user.password, newPassword: "new-password" }, user.token);
        expect(res.body.success).toBe(true);

        expect((await getCart(res.body.token)).body.success).toBe(true);
        expect((await getCart(user.token)).body.authFailed).toBe(true);
        expect((await login({ email: user.email, password: "new-password" })).body.success).toBe(true);
    });
});

describe("login tokens", () => {
    it("stop working when the account is deleted", async () => {
        const user = await registerUser();
        await userModel.deleteOne({ _id: user.userId });
        expect((await getCart(user.token)).body).toMatchObject({ success: false, authFailed: true });
    });

    it("from before v2 (no session version) still work", async () => {
        const user = await registerUser();
        const old = jwt.sign({ id: user.userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
        expect((await getCart(old)).body.success).toBe(true);
    });
});

describe("profile", () => {
    it("returns the account details", async () => {
        const user = await registerUser({ name: "Asha" });
        expect(await profile(user.token)).toEqual({
            name: "Asha",
            email: user.email,
            emailVerified: true,
            addresses: [],
            wishlist: [],
        });
    });

    it("changes the name", async () => {
        const user = await registerUser();
        const res = await post("/api/user/profile/update", { name: "  New Name  " }, user.token);
        expect(res.body.success).toBe(true);
        expect((await profile(user.token)).name).toBe("New Name");
    });

    it("needs a login", async () => {
        const res = await post("/api/user/profile");
        expect(res.body).toMatchObject({ success: false, authFailed: true });
    });
});

describe("address book", () => {
    let user;
    const call = (path, body) => post(`/api/user/address/${path}`, body, user.token);
    const home = { ...address, street: "1 Home Street" };
    const office = { ...address, street: "2 Office Road" };

    beforeEach(async () => {
        user = await registerUser();
    });

    it("adds, edits and removes addresses", async () => {
        const added = await call("add", { address: home });
        expect(added.body.success).toBe(true);
        expect(added.body.addresses).toHaveLength(1);
        const id = added.body.addresses[0]._id;

        const edited = await call("update", { id, address: { ...home, city: "Mysuru" } });
        expect(edited.body.addresses[0]).toMatchObject({ _id: id, city: "Mysuru", street: "1 Home Street" });

        const removed = await call("remove", { id });
        expect(removed.body.addresses).toEqual([]);
    });

    it("makes an address the default by moving it first", async () => {
        await call("add", { address: home });
        const { addresses } = (await call("add", { address: office })).body;
        expect(addresses.map((a) => a.street)).toEqual(["1 Home Street", "2 Office Road"]);

        const res = await call("default", { id: addresses[1]._id });
        expect(res.body.addresses.map((a) => a.street)).toEqual(["2 Office Road", "1 Home Street"]);
        expect((await profile(user.token)).addresses[0].street).toBe("2 Office Road");
    });

    it("keeps at most 10", async () => {
        for (let i = 0; i < 10; i += 1) {
            expect((await call("add", { address: home })).body.success).toBe(true);
        }
        const res = await call("add", { address: home });
        expect(res.body).toMatchObject({ success: false, message: expect.stringMatching(/up to 10/) });
    });

    it("checks the address fields", async () => {
        const res = await call("add", { address: { ...home, zipcode: "" } });
        expect(res.body).toEqual({ success: false, message: "address.zipcode: Required" });
    });

    it("can't touch another customer's addresses", async () => {
        const other = await registerUser();
        const { addresses } = (await post("/api/user/address/add", { address: home }, other.token)).body;
        const id = addresses[0]._id;

        expect((await call("update", { id, address: office })).body).toEqual({ success: false, message: "Address not found" });
        expect((await call("default", { id })).body.success).toBe(false);
        await call("remove", { id });
        expect((await profile(other.token)).addresses).toHaveLength(1);
    });
});

describe("wishlist", () => {
    let user;
    let productId;
    const call = (path, body, token = user.token) => post(`/api/user/wishlist/${path}`, body, token);

    beforeEach(async () => {
        user = await registerUser();
        productId = String((await createProduct())._id);
    });

    it("adds a product once and removes it", async () => {
        await call("add", { productId });
        const again = await call("add", { productId });
        expect(again.body.wishlist).toEqual([productId]);

        const removed = await call("remove", { productId });
        expect(removed.body.wishlist).toEqual([]);
    });

    it("won't add a product that doesn't exist", async () => {
        const res = await call("add", { productId: "0123456789abcdef01234567" });
        expect(res.body).toEqual({ success: false, message: "This product is no longer available" });
    });

    it("needs a login", async () => {
        const res = await post("/api/user/wishlist/add", { productId });
        expect(res.body).toMatchObject({ success: false, authFailed: true });
    });
});
