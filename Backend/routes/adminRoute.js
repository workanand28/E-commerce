import express from "express";
import { getStats, getAttention, getEmailStatus, testEmail } from "../controllers/adminController.js";
import adminAuth from "../middleware/adminAuth.js";
import validate from "../middleware/validate.js";
import { statsSchema, testEmailSchema } from "../validation/schemas.js";
import { emailIpLimiter } from "../middleware/rateLimits.js";

// The admin dashboard
const adminRouter = express.Router();

adminRouter.post("/stats", adminAuth, validate(statsSchema), getStats);
adminRouter.post("/attention", adminAuth, getAttention);
adminRouter.post("/email", adminAuth, getEmailStatus);
adminRouter.post("/email/test", adminAuth, emailIpLimiter, validate(testEmailSchema), testEmail);

export default adminRouter;
