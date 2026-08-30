import nodemailer from "nodemailer";
import type { Appointment } from "./types";
import { clinic } from "./config";

/**
 * Sends the appointment confirmation email. If SMTP is not configured,
 * the email is logged to the server console instead of being sent, so
 * the confirmation flow still works end-to-end in a local demo.
 *
 * Returns true if a real email was dispatched.
 */
type MailMode = "gmail" | "smtp" | "none";

interface MailTransport {
  mode: MailMode;
  transporter?: nodemailer.Transporter;
  from: string;
}

/**
 * Picks the email transport based on configured env vars, in priority
 * order: Gmail -> generic SMTP -> none (console fallback).
 *
 * Gmail uses nodemailer's built-in "gmail" service with an App Password
 * (NOT your normal Google password). Create one at
 * https://myaccount.google.com/apppasswords (requires 2FA enabled).
 */
function getTransport(): MailTransport {
  const gmailUser = process.env.GMAIL_USER;
  const gmailPass = process.env.GMAIL_APP_PASSWORD;
  if (gmailUser && gmailPass) {
    return {
      mode: "gmail",
      transporter: nodemailer.createTransport({
        service: "gmail",
        auth: { user: gmailUser, pass: gmailPass },
      }),
      from: process.env.MAIL_FROM || `${clinic.name} <${gmailUser}>`,
    };
  }

  const host = process.env.SMTP_HOST;
  if (host) {
    return {
      mode: "smtp",
      transporter: nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        auth:
          process.env.SMTP_USER && process.env.SMTP_PASS
            ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
            : undefined,
      }),
      from: process.env.MAIL_FROM || `${clinic.name} <noreply@example.com>`,
    };
  }

  return { mode: "none", from: process.env.MAIL_FROM || `${clinic.name} <noreply@example.com>` };
}

export async function sendConfirmationEmail(appt: Appointment): Promise<boolean> {
  const subject = `Appointment confirmed - ${clinic.name} (${appt.triageLevel.toUpperCase()})`;
  const text = buildText(appt);
  const html = buildHtml(appt);

  const { mode, transporter, from } = getTransport();

  if (mode === "none" || !transporter) {
    // Demo fallback: no email provider configured.
    console.log("\n========== [EMAIL - not sent, no provider configured] ==========");
    console.log(`To:      ${appt.patientEmail}`);
    console.log(`Subject: ${subject}`);
    console.log(text);
    console.log("Tip: set GMAIL_USER + GMAIL_APP_PASSWORD to send real emails.");
    console.log("================================================================\n");
    return false;
  }

  await transporter.sendMail({ from, to: appt.patientEmail, subject, text, html });
  console.log(`[email] confirmation sent to ${appt.patientEmail} via ${mode} (ref ${appt.id})`);
  return true;
}

function buildText(appt: Appointment): string {
  return [
    `Hello ${appt.patientName},`,
    ``,
    `Your appointment at ${clinic.name} is confirmed.`,
    ``,
    `Reference:  ${appt.id}`,
    `When:       ${appt.slotLabel}`,
    `Triage:     ${appt.triageLevel.toUpperCase()}`,
    `Location:   ${appt.locationName}`,
    `Address:    ${appt.locationAddress}`,
    `Phone:      ${appt.locationPhone}`,
    ``,
    `Reason for visit: ${appt.symptomSummary}`,
    ``,
    ...(appt.needsAmbulance
      ? [
          `--- Ambulance requested ---`,
          `Pickup address: ${appt.ambulanceAddress ?? "(not provided)"}`,
          `Callback phone: ${appt.ambulancePhone ?? "(not provided)"}`,
          `For immediate dispatch call ${clinic.ambulanceNumber}. Our team will also contact you.`,
          ``,
        ]
      : []),
    `If your symptoms worsen before your appointment, call ${clinic.emergencyNumber} or go to the nearest emergency room.`,
    ``,
    `Thank you,`,
    `${clinic.name}`,
  ].join("\n");
}

function buildHtml(appt: Appointment): string {
  const color =
    appt.triageLevel === "critical" ? "#dc2626" : appt.triageLevel === "urgent" ? "#ea580c" : "#16a34a";
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
    <div style="background:#1b6ff5;color:#fff;padding:20px 24px">
      <h2 style="margin:0">${clinic.name}</h2>
      <p style="margin:4px 0 0;opacity:.9">Appointment Confirmation</p>
    </div>
    <div style="padding:24px;color:#0f172a">
      <p>Hello <strong>${escapeHtml(appt.patientName)}</strong>,</p>
      <p>Your appointment is <strong>confirmed</strong>. Details below:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0">
        <tr><td style="padding:8px 0;color:#64748b">Reference</td><td style="padding:8px 0"><strong>${appt.id}</strong></td></tr>
        <tr><td style="padding:8px 0;color:#64748b">When</td><td style="padding:8px 0"><strong>${appt.slotLabel}</strong></td></tr>
        <tr><td style="padding:8px 0;color:#64748b">Triage</td><td style="padding:8px 0"><span style="background:${color};color:#fff;padding:2px 10px;border-radius:9999px;font-size:12px">${appt.triageLevel.toUpperCase()}</span></td></tr>
        <tr><td style="padding:8px 0;color:#64748b">Location</td><td style="padding:8px 0"><strong>${escapeHtml(appt.locationName)}</strong><br/><span style="color:#64748b">${escapeHtml(appt.locationAddress)}</span></td></tr>
        <tr><td style="padding:8px 0;color:#64748b">Clinic phone</td><td style="padding:8px 0">${escapeHtml(appt.locationPhone)}</td></tr>
      </table>
      <p style="color:#64748b;font-size:14px">Reason for visit: ${escapeHtml(appt.symptomSummary)}</p>
      ${
        appt.needsAmbulance
          ? `<div style="background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;padding:12px;border-radius:8px;font-size:14px">
        <strong>Ambulance requested</strong>
        <table style="width:100%;border-collapse:collapse;margin-top:8px">
          <tr><td style="padding:4px 0;width:120px">Pickup address</td><td style="padding:4px 0"><strong>${escapeHtml(appt.ambulanceAddress ?? "(not provided)")}</strong></td></tr>
          <tr><td style="padding:4px 0">Callback phone</td><td style="padding:4px 0"><strong>${escapeHtml(appt.ambulancePhone ?? "(not provided)")}</strong></td></tr>
        </table>
        <p style="margin:8px 0 0">For immediate dispatch call ${clinic.ambulanceNumber}. Our team will also reach out to you.</p>
      </div>`
          : ""
      }
      <p style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;padding:12px;border-radius:8px;font-size:14px">
        If your symptoms worsen before your appointment, call ${clinic.emergencyNumber} or go to the nearest emergency room.
      </p>
      <p style="margin-top:24px">Thank you,<br/>${clinic.name}</p>
    </div>
  </div>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
