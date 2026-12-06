import userModel from "../models/userModel.js";
import bcrypt from "bcrypt";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { createOneTimeToken, hashToken, HOUR } from "../utils/tokens.js";
import { sendLater, sendPasswordResetEmail, sendVerificationEmail } from "../utils/email.js";

const RESET_LIFETIME = HOUR;
const VERIFY_LIFETIME = 24 * HOUR;
// Another reset or verification email can be asked for after this long
const RESEND_WAIT = 60 * 1000;
const REGISTER_REPLY = "If this email can be registered, check your inbox for a verification link. If you already have an account, sign in or request another link.";
const RESEND_REPLY = "If an unverified account matches this email, a verification link will be sent. Check your inbox.";

// sv is the account's session version; see sessionVersion in userModel
const createToken = (user)=>{
    return jwt.sign({id:user._id, sv:user.sessionVersion ?? 0},process.env.JWT_SECRET,{expiresIn:'7d'})
}

const hashPassword = async (password) => bcrypt.hash(password, await bcrypt.genSalt(10));

// Emails are matched ignoring capitals: accounts made before v2 may have stored them mixed case
const findByEmail = (email) => userModel.findOne({ email }).collation({ locale: "en", strength: 2 });

// True if a link with this expiry time was sent less than RESEND_WAIT ago
const sentRecently = (expires, lifetime) => expires && expires.getTime() - Date.now() > lifetime - RESEND_WAIT;

// Gives the user a new email verification link; sendVerification emails it
const startEmailVerification = async (user) => {
    const { token, hash } = createOneTimeToken();
    user.emailVerified = false;
    user.emailVerifyToken = hash;
    user.emailVerifyExpires = new Date(Date.now() + VERIFY_LIFETIME);
    await user.save();
    return token;
};

// Starts sending without waiting for the mail service; a failure is logged with its reason
const sendVerification = (user, token) => {
    sendLater("email confirmation", () => sendVerificationEmail(user, token));
};

//  routes forLogin User
const loginUser = async (req, res) => {
  try {
    const {email,password}=req.body;

    const user = await findByEmail(email)
    if(!user){
      return res.json({success:false , message:"Invalid email or password"})
    }

    const isMatch = await bcrypt.compare(password,user.password);

    if(isMatch){
      if (user.emailVerified === false) {
        return res.json({
          success: false,
          needsVerification: true,
          message: "Verify your email before signing in. You can request another verification link.",
        });
      }
      const token  = createToken(user);
      res.json({success:true,token})
    }else{
      res.json({success:false,message:"Invalid email or password"})
    }



  } catch (error) {
    console.log(error);
    res.json({success:false,message:error.message})
  }
};

// Email and password length are checked by registerSchema
const registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const exist = await findByEmail(email);
    if (exist) {
      return res.status(202).json({ success: true, message: REGISTER_REPLY });
    }

    const user = new userModel({
        name,
        email,
        password: await hashPassword(password),
        emailVerified: false,
    })
    const verificationToken = await startEmailVerification(user);
    sendVerification(user, verificationToken);
    res.status(202).json({ success: true, message: REGISTER_REPLY });

  } catch (error) {
    console.error("Customer registration failed:", error.message);
    res.status(500).json({ success: false, message: "We couldn't create your account. Please try again." });
  }
};

// Compares in constant time, so response times don't give away how much of a guess was right
const sameText = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a)).digest(),
    crypto.createHash("sha256").update(String(b)).digest(),
  );

const adminLogin = async (req, res) => {
  try {
    const {email,password} = req.body
    // Both are checked every time, so a right email with a wrong password takes no longer
    const emailMatches = sameText(email, process.env.ADMIN_EMAIL)
    const passwordMatches = sameText(password, process.env.ADMIN_PASSWORD)
    if(emailMatches && passwordMatches){
      const token = jwt.sign({role:'admin',email},process.env.JWT_SECRET,{expiresIn:'12h'})
      res.json({success:true,token})
    }else{
      res.json({success:false,message:"Invalid credentails"})
    }


  } catch (error) {
    console.log(error);
    res.json({success:false,message:error.message});
  }
};

// The answer is the same whether or not the email has an account,
// so this can't be used to find out who shops here
const FORGOT_REPLY = "If that email has an account, a link to reset the password is on its way. It expires in 1 hour.";

const forgotPassword = async (req, res) => {
    try {
        const user = await findByEmail(req.body.email);
        if (user && !sentRecently(user.passwordResetExpires, RESET_LIFETIME)) {
            const { token, hash } = createOneTimeToken();
            user.passwordResetToken = hash;
            user.passwordResetExpires = new Date(Date.now() + RESET_LIFETIME);
            await user.save();
            sendLater("password reset", () => sendPasswordResetEmail(user, token));
        }
        res.json({ success: true, message: FORGOT_REPLY });
    } catch (error) {
        console.error("Email verification failed:", error instanceof Error ? error.name : "Unknown error");
        res.json({ success: false, message: error.message });
    }
};

// Sets a new password from a reset link, logs out every other session and logs this one in
const resetPassword = async (req, res) => {
    try {
        const { token, password } = req.body;
        const user = await userModel.findOne({
            passwordResetToken: hashToken(token),
            passwordResetExpires: { $gt: new Date() },
        });
        if (!user) {
            return res.json({
                success: false,
                message: "This reset link is invalid or has expired. Ask for a new one.",
                invalidLink: true,
            });
        }

        user.password = await hashPassword(password);
        user.sessionVersion = (user.sessionVersion ?? 0) + 1;
        user.passwordResetToken = undefined;
        user.passwordResetExpires = undefined;
        // The link arrived by email, so the address is confirmed too
        if (user.emailVerified === false) {
            user.emailVerified = true;
            user.emailVerifyToken = undefined;
            user.emailVerifyExpires = undefined;
        }
        await user.save();

        res.json({ success: true, message: "Password changed. You're logged in.", token: createToken(user) });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
};

// Works without logging in, since the link may be opened on another device
const verifyEmail = async (req, res) => {
    try {
        const tokenHash = hashToken(req.body.token);
        const user = await userModel.findOneAndUpdate(
            { emailVerifyToken: tokenHash, emailVerifyExpires: { $gt: new Date() } },
            { $set: { emailVerified: true }, $unset: { emailVerifyToken: 1, emailVerifyExpires: 1 } },
        );
        if (!user) {
            const pending = await userModel.findOne({ emailVerifyToken: tokenHash }, { emailVerifyExpires: 1 });
            const expired = pending?.emailVerifyExpires && pending.emailVerifyExpires <= new Date();
            return res.json({
                success: false,
                expired: Boolean(expired),
                message: expired
                    ? "This verification link has expired. Request a new one below."
                    : "This verification link is invalid or has already been used. Request a new one below.",
            });
        }
        res.json({ success: true, message: "Email confirmed. Thank you!" });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
};

const resendVerification = async (req, res) => {
    try {
        const user = await findByEmail(req.body.email);
        if (user?.emailVerified === false && !sentRecently(user.emailVerifyExpires, VERIFY_LIFETIME)) {
            const verificationToken = await startEmailVerification(user);
            sendVerification(user, verificationToken);
        }
        res.json({ success: true, message: RESEND_REPLY });
    } catch (error) {
        console.error("Verification resend failed:", error instanceof Error ? error.name : "Unknown error");
        res.status(500).json({ success: false, message: "Unable to process this request right now. Please try again later." });
    }
};

// Returns a new token for this session; every other session is logged out
const changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        const user = await userModel.findById(req.userId);
        if (!(await bcrypt.compare(currentPassword, user.password))) {
            return res.json({ success: false, message: "Your current password is wrong" });
        }
        user.password = await hashPassword(newPassword);
        user.sessionVersion = (user.sessionVersion ?? 0) + 1;
        await user.save();
        res.json({ success: true, message: "Password changed", token: createToken(user) });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
};

export {
    loginUser,
    registerUser,
    adminLogin,
    forgotPassword,
    resetPassword,
    verifyEmail,
    resendVerification,
    changePassword,
};
