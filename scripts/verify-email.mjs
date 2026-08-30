// Standalone Gmail credential check. Loads .env.local, verifies the SMTP
// login WITHOUT sending an email, then (optionally) sends a test email to
// yourself if you pass --send.
//
//   node scripts/verify-email.mjs          # verify login only
//   node scripts/verify-email.mjs --send   # also send a test email to GMAIL_USER
//
// Delete this file when you're done; it's a debug helper.

import { readFileSync } from "node:fs";
import nodemailer from "nodemailer";

function loadEnv(path) {
  try {
    const text = readFileSync(path, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(m[1] in process.env)) process.env[m[1]] = val;
    }
  } catch {
    console.error(`Could not read ${path}`);
  }
}

loadEnv(".env.local");

const user = process.env.GMAIL_USER;
const pass = process.env.GMAIL_APP_PASSWORD;

console.log("GMAIL_USER:", user ? user : "<missing>");
console.log("GMAIL_APP_PASSWORD:", pass ? `set (${pass.length} chars)` : "<missing>");

if (!user || !pass) {
  console.error("\nMissing GMAIL_USER or GMAIL_APP_PASSWORD in .env.local");
  process.exit(1);
}
if (/\s/.test(pass)) {
  console.warn("\nWARNING: your app password contains spaces. Remove all spaces (it should be 16 characters).");
}

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user, pass },
});

try {
  await transporter.verify();
  console.log("\nSUCCESS: Gmail login works. The app can send emails.");

  if (process.argv.includes("--send")) {
    const info = await transporter.sendMail({
      from: process.env.MAIL_FROM || user,
      to: user,
      subject: "Test email from Pre-Diagnosis Agent",
      text: "If you received this, Gmail sending is configured correctly.",
    });
    console.log("Test email sent. messageId:", info.messageId);
  } else {
    console.log("Run with --send to also send a test email to yourself.");
  }
} catch (err) {
  console.error("\nFAILED to authenticate with Gmail:");
  console.error(err.message);
  console.error(
    "\nCommon causes:\n" +
      " - Using your normal Google password instead of an App Password\n" +
      " - 2-Step Verification not enabled on the account\n" +
      " - App Password copied with spaces (must be 16 chars, no spaces)\n" +
      " - GMAIL_USER is not the same account the App Password was created for",
  );
  process.exit(1);
}
