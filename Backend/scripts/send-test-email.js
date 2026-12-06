// Sends a test email with the settings in .env, and prints why it failed if it does.
//
// Run from Backend/: npm run email:test -- you@example.com
import "dotenv/config";
import { describeEmail, emailSettingErrors, sendTestEmail } from "../utils/email.js";

const to = process.argv[2];
if (!to || !to.includes("@")) {
    console.error("Usage: npm run email:test -- you@example.com");
    process.exit(1);
}

const errors = emailSettingErrors();
if (errors.length) {
    console.error(`Fix these settings first:\n${errors.map((error) => `- ${error}`).join("\n")}`);
    process.exit(1);
}

console.log(`Sending a test email to ${to} through ${describeEmail()}...`);
try {
    const result = await sendTestEmail(to);
    console.log(`Sent${result.id ? ` (id ${result.id})` : ""}. Check the inbox, and the spam folder too.`);
} catch (error) {
    console.error(`Not sent: ${error.message}`);
    process.exit(1);
}
