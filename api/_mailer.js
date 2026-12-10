import nodemailer from "nodemailer";

// SMTP transport for Azure Communication Services (or any SMTP server).
// All values come from environment variables; nothing is hard-coded.
let transporter = null;

export function smtpConfigured() {
  const { SMTP_HOST, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM } = process.env;
  return Boolean(SMTP_HOST && SMTP_USERNAME && SMTP_PASSWORD && SMTP_FROM);
}

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE).toLowerCase() === "true", // false => STARTTLS on 587
    requireTLS: true,
    auth: { user: process.env.SMTP_USERNAME, pass: process.env.SMTP_PASSWORD },
  });
  return transporter;
}

export async function sendMail({ to, subject, html, text, replyTo }) {
  if (!smtpConfigured()) throw new Error("SMTP is not configured.");
  const from = process.env.SMTP_FROM_NAME
    ? `"${process.env.SMTP_FROM_NAME}" <${process.env.SMTP_FROM}>`
    : process.env.SMTP_FROM;
  return getTransporter().sendMail({ from, to, subject, html, text, ...(replyTo ? { replyTo } : {}) });
}

export const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
