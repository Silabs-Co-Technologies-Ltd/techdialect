/**
 * Server-side SMTP mailer configured via environment variables (SMTP_*)
 * and optional in-memory Admin Console overrides.
 * Credentials are never returned to the browser or written to disk.
 */
import net from "node:net";
import nodemailer from "nodemailer";

const EMAIL_RE = /^[^\s@<>()[\]\\,;:'"]+@[^\s@<>()[\]\\,;:'"]+\.[^\s@<>()[\]\\,;:'"]+$/;
const HOSTNAME_RE = /^(?=.{1,253}$)(?!-)(?:[a-zA-Z0-9-]{1,63}\.)*[a-zA-Z0-9-]{1,63}$/;
const CTRL_RE = /[\r\n\0]/g;

function cleanHeader(value, maxLen = 120) {
  return String(value || "").replace(CTRL_RE, " ").trim().slice(0, maxLen);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isBlockedHost(rawHost) {
  const host = String(rawHost || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    return true;
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const parts = host.split(".").map((n) => Number(n));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (host === "::" || host === "::1") return true;
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
    if (host.startsWith("::ffff:")) {
      return isBlockedHost(host.slice(7));
    }
    return false;
  }
  return !HOSTNAME_RE.test(host);
}

function parseAppUrl(rawUrl) {
  const val = String(rawUrl || "").trim();
  if (!val) return { ok: true, url: "" };
  if (/[\r\n\0]/.test(val)) return { ok: false, error: "App URL contains invalid characters." };
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: "App URL must start with https:// or http://." };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: "App URL must not include credentials." };
    }
    return { ok: true, url: parsed.origin };
  } catch {
    return { ok: false, error: "App URL must be a valid URL (e.g. https://silabs.com.ng)." };
  }
}

function parsePort(rawPort) {
  const n = Number.parseInt(String(rawPort || "587"), 10);
  if (!Number.isFinite(n) || n < 1 || n > 65535) return null;
  return n;
}

const initialPort = parsePort(process.env.SMTP_PORT || "587") || 587;
const initialSecure =
  process.env.SMTP_SECURE === "1" ||
  process.env.SMTP_SECURE === "true" ||
  initialPort === 465;

const smtpState = {
  host: String(process.env.SMTP_HOST || "").trim(),
  port: initialPort,
  secure: initialSecure,
  user: String(process.env.SMTP_USER || "").trim(),
  pass: String(process.env.SMTP_PASS || ""),
  fromEmail: String(process.env.SMTP_FROM_EMAIL || "").trim(),
  fromName: cleanHeader(process.env.SMTP_FROM_NAME || "TechDialect · Silab & Co", 80),
  appUrl: parseAppUrl(process.env.APP_URL || "").url || "",
  updatedAt: null,
};

export function isSmtpConfigured() {
  return Boolean(
    smtpState.host &&
      !isBlockedHost(smtpState.host) &&
      smtpState.port &&
      EMAIL_RE.test(smtpState.fromEmail || smtpState.user)
  );
}

export function getSmtpPublicConfig() {
  return {
    host: smtpState.host,
    port: smtpState.port,
    secure: smtpState.secure,
    user: smtpState.user,
    hasPassword: Boolean(smtpState.pass),
    fromEmail: smtpState.fromEmail,
    fromName: smtpState.fromName,
    appUrl: smtpState.appUrl,
    updatedAt: smtpState.updatedAt,
    configured: isSmtpConfigured(),
    envConfigured: Boolean(process.env.SMTP_HOST),
  };
}

export function updateSmtpConfig(input = {}) {
  const rawHost = String(input.host || "");
  if (/[\r\n\0]/.test(rawHost)) {
    return { ok: false, error: "SMTP host contains invalid characters." };
  }
  const host = rawHost.trim().toLowerCase();
  if (!host) return { ok: false, error: "SMTP host is required." };
  if (/^https?:\/\//i.test(host) || /[\s/\\@]/.test(host)) {
    return { ok: false, error: "Enter a hostname only (for example, smtp.gmail.com)." };
  }
  if (isBlockedHost(host)) {
    return { ok: false, error: "Enter a valid public SMTP server hostname (private or local addresses are not allowed)." };
  }

  const port = parsePort(input.port);
  if (!port) return { ok: false, error: "Port must be a number between 1 and 65535." };

  const secure = input.secure === "1" || input.secure === "true" || input.secure === true || input.secure === "on";
  const user = cleanHeader(input.user, 160);
  const newPass = typeof input.pass === "string" ? input.pass : "";
  const clearPass = input.clear_pass === "1" || input.clear_pass === "on";
  const fromEmail = cleanHeader(input.from_email || user, 160).toLowerCase();
  if (!fromEmail || !EMAIL_RE.test(fromEmail)) {
    return { ok: false, error: "Enter a valid From email address." };
  }
  const fromName = cleanHeader(input.from_name || "TechDialect · Silab & Co", 80) || "TechDialect";

  const appUrlRes = parseAppUrl(input.app_url || "");
  if (!appUrlRes.ok) return appUrlRes;

  smtpState.host = host;
  smtpState.port = port;
  smtpState.secure = secure;
  smtpState.user = user;
  if (clearPass) {
    smtpState.pass = "";
  } else if (newPass.length > 0) {
    smtpState.pass = newPass;
  }
  smtpState.fromEmail = fromEmail;
  smtpState.fromName = fromName;
  smtpState.appUrl = appUrlRes.url;
  smtpState.updatedAt = new Date().toISOString();

  return { ok: true, config: getSmtpPublicConfig() };
}

export function buildBaseUrl(req) {
  if (smtpState.appUrl) return smtpState.appUrl;
  const envUrl = parseAppUrl(process.env.APP_URL || "");
  if (envUrl.ok && envUrl.url) return envUrl.url;

  const forwardedHost = String(req.get("x-forwarded-host") || "").split(",")[0].trim();
  const rawHost = forwardedHost || String(req.get("host") || "").trim();
  const hostOnly = rawHost.split(":")[0].toLowerCase();

  const trusted = String(process.env.TRUSTED_HOSTS || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  if (trusted.length > 0 && trusted.includes(hostOnly)) {
    const proto = String(req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
    return `${proto === "http" ? "http" : "https"}://${rawHost}`;
  }

  if (rawHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
    const proto = String(req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
    return `${proto === "http" ? "http" : "https"}://${rawHost}`;
  }

  return "http://127.0.0.1:3000";
}

function createTransport() {
  if (!isSmtpConfigured()) {
    throw new Error("SMTP is not configured yet. Save SMTP host, port, and sender email first.");
  }
  const options = {
    host: smtpState.host,
    port: smtpState.port,
    secure: smtpState.secure,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: {
      rejectUnauthorized: true,
      servername: smtpState.host,
    },
  };
  if (smtpState.user && smtpState.pass) {
    options.auth = { user: smtpState.user, pass: smtpState.pass };
  }
  return nodemailer.createTransport(options);
}

function formatFrom() {
  const email = smtpState.fromEmail || smtpState.user;
  const safeName = cleanHeader(smtpState.fromName, 80).replace(/["\\]/g, "");
  return safeName ? `"${safeName}" <${email}>` : email;
}

export async function sendTestEmail(toEmail) {
  const to = cleanHeader(toEmail, 160).toLowerCase();
  if (!EMAIL_RE.test(to)) {
    throw new Error("Enter a valid recipient email address.");
  }
  const transport = createTransport();
  await transport.verify();
  const safeName = escapeHtml(smtpState.fromName || "TechDialect");
  const safeHost = escapeHtml(`${smtpState.host}:${smtpState.port}`);
  await transport.sendMail({
    from: formatFrom(),
    to,
    subject: "TechDialect SMTP test successful",
    text: `Hello,\n\nYour SMTP settings for TechDialect (${smtpState.host}:${smtpState.port}) are working.\n\n— Silab & Co Technologies Ltd (silabs.com.ng)`,
    html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:560px;margin:0 auto;padding:28px 24px;color:#1a1a2e;border:1px solid #e2e8f0;border-radius:14px">
      <p style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#1e2fa3;font-weight:700;margin:0 0 8px">TechDialect · silabs.com.ng</p>
      <h1 style="font-size:20px;margin:0 0 12px">SMTP connection verified</h1>
      <p style="font-size:15px;line-height:1.55;margin:0 0 16px;color:#334155">This test message confirms that <strong>${safeName}</strong> can send emails through <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">${safeHost}</code>.</p>
      <p style="font-size:13px;color:#64748b;margin:0">Silab &amp; Co Technologies Ltd</p>
    </div>`,
  });
}

export async function sendLoginLinkEmail({ toEmail, username, loginUrl, expiresMinutes = 60, isFirstUser = false, role = "user" }) {
  const to = cleanHeader(toEmail, 160).toLowerCase();
  if (!EMAIL_RE.test(to)) {
    throw new Error(`Invalid recipient email for ${username || "user"}.`);
  }
  const parsedUrl = new URL(loginUrl);
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("Login link URL must use http or https.");
  }

  const expiryLabel =
    expiresMinutes >= 1440
      ? `${Math.round(expiresMinutes / 1440)} day${Math.round(expiresMinutes / 1440) === 1 ? "" : "s"}`
      : `${expiresMinutes} minute${expiresMinutes === 1 ? "" : "s"}`;

  const greetingBadge = isFirstUser ? "Founding / First User" : role === "admin" ? "Administrator" : "Contributor";
  const safeUser = escapeHtml(username);
  const safeUrl = escapeHtml(parsedUrl.toString());
  const safeRole = escapeHtml(role === "admin" ? "Admin Console" : "Learning Dashboard");
  const safeBadge = escapeHtml(greetingBadge);

  const transport = createTransport();
  await transport.sendMail({
    from: formatFrom(),
    to,
    subject: isFirstUser
      ? `Your TechDialect login link — Welcome back, ${cleanHeader(username, 40)}!`
      : `Your TechDialect sign-in link`,
    text: [
      `Hello ${username},`,
      ``,
      isFirstUser
        ? `Thank you for being one of our first users on TechDialect (a product of silabs.com.ng).`
        : `Here is your one-time sign-in link for TechDialect.`,
      ``,
      `Account role: ${role}`,
      `Open this link to sign in to your ${role === "admin" ? "Admin Console" : "Learning Dashboard"}:`,
      parsedUrl.toString(),
      ``,
      `This link can only be used once and expires in ${expiryLabel}.`,
      `After signing in, you can set a password from your dashboard.`,
      ``,
      `If you did not expect this email, you can safely ignore it.`,
      ``,
      `— Silab & Co Technologies Ltd (silabs.com.ng)`,
    ].join("\n"),
    html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
      <div style="background:#1a1a2e;padding:22px 26px;color:#ffffff">
        <p style="margin:0;font-size:18px;font-weight:800;letter-spacing:-0.01em">tech<span style="color:#ff9d4a">dialect</span>.</p>
        <p style="margin:4px 0 0;font-size:12px;color:#c8d2ea">A product of silabs.com.ng · Silab &amp; Co Technologies Ltd</p>
      </div>
      <div style="padding:28px 26px;color:#1a1a2e">
        <span style="display:inline-block;background:#eef2ff;color:#1e2fa3;font-size:12px;font-weight:700;padding:4px 10px;border-radius:6px;margin-bottom:14px">${safeBadge}</span>
        <h1 style="font-size:21px;margin:0 0 10px;line-height:1.3">Hello ${safeUser},</h1>
        <p style="font-size:15px;line-height:1.6;color:#334155;margin:0 0 20px">${
          isFirstUser
            ? "You are recognized as one of the first users on TechDialect. Use the button below to access your account right away and open your "
            : "Use the secure one-time button below to sign in to your "
        }<strong>${safeRole}</strong>.</p>
        <p style="margin:0 0 22px">
          <a href="${safeUrl}" style="display:inline-block;background:#e85d04;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 24px;border-radius:10px">Sign in to TechDialect →</a>
        </p>
        <p style="font-size:13px;line-height:1.55;color:#64748b;margin:0 0 12px">This one-time link expires in <strong>${escapeHtml(expiryLabel)}</strong>. After signing in, you can set your own password from your account menu.</p>
        <p style="font-size:12px;line-height:1.5;color:#64748b;margin:0;word-break:break-all">Or copy and paste this link:<br>${safeUrl}</p>
      </div>
    </div>`,
  });
}
