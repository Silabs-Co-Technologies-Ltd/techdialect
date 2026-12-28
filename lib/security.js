import crypto from "node:crypto";

const WINDOW_SECONDS = 60;
const LIMITS = new Map([
  ["GET /api/translate", 30],
  ["POST /api/translate_article", 6],
  ["POST /translate_article", 6],
  ["POST /login", 10],
  ["POST /register", 6],
  ["POST /admin/setup", 5],
  ["GET /admin/messages/export", 10],
  ["POST /translate", 30],
]);
const ADMIN_POST_LIMIT = 30;
const CREATOR_POST_LIMIT = 20;

// In-memory rate limit counters (mirrors SQLite request_quotas from legacy_security.py)
const quotas = new Map();

export function ensureCsrf(req) {
  if (!req.session) return "";
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("base64url");
  }
  return req.session.csrfToken;
}

export function safeCompare(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function validCsrf(req) {
  const expected = req.session?.csrfToken || "";
  const supplied = req.get("X-CSRF-Token") || (req.body && req.body.csrf_token) || "";
  return safeCompare(supplied, expected);
}

function hasMatchingOrigin(req) {
  const origin = req.get("Origin");
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const forwardedHost = (req.get("X-Forwarded-Host") || "").split(",")[0].trim().toLowerCase();
    const host = (req.get("Host") || "").split(",")[0].trim().toLowerCase();
    const originHost = parsed.host.toLowerCase();
    return Boolean(originHost && (originHost === forwardedHost || originHost === host));
  } catch {
    return false;
  }
}

export function requireCsrf(req, res, next) {
  if (!hasMatchingOrigin(req)) {
    return res.status(403).send("Cross-origin request rejected");
  }
  if (!validCsrf(req)) {
    return res.status(400).send("Invalid or missing CSRF token");
  }
  next();
}

export function parsePositiveId(raw) {
  const str = String(raw ?? "").trim();
  if (!/^[1-9]\d{0,9}$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function noStore(_req, res, next) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
}

export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "base-uri 'self'; object-src 'none'; form-action 'self'");
  // Omit X-Frame-Options: DENY so the AI Studio preview iframe can render the app.
  next();
}

export function rateLimiter(secret) {
  return (req, res, next) => {
    const key = `${req.method} ${req.path}`;
    let limit = LIMITS.get(key);
    let bucketLabel = req.path;
    if (!limit && req.method === "POST" && req.path.startsWith("/admin/")) {
      limit = ADMIN_POST_LIMIT;
      bucketLabel = "POST:/admin/*";
    }
    if (!limit && req.method === "POST" && req.path.startsWith("/creator/")) {
      limit = CREATOR_POST_LIMIT;
      bucketLabel = "POST:/creator/*";
    }
    if (!limit) return next();

    const address = req.ip || req.socket?.remoteAddress || "unknown";
    const id = crypto
      .createHmac("sha256", secret)
      .update(`${address}|${bucketLabel}`)
      .digest("hex");
    const now = Math.floor(Date.now() / 1000);
    const windowNum = Math.floor(now / WINDOW_SECONDS);
    const bucketKey = `${id}:${windowNum}`;

    const count = (quotas.get(bucketKey) || 0) + 1;
    quotas.set(bucketKey, count);

    if (quotas.size > 2000 || (count === 1 && now % 60 === 0)) {
      for (const k of quotas.keys()) {
        const w = Number(k.split(":")[1]);
        if (w < windowNum - 2) quotas.delete(k);
      }
    }

    if (count > limit) {
      const retry = WINDOW_SECONDS - (now % WINDOW_SECONDS);
      res.setHeader("Retry-After", String(retry));
      return res.status(429).json({ error: "Rate limit exceeded. Please try again shortly." });
    }
    next();
  };
}

export function flash(req, category, message) {
  if (!req.session) return;
  if (!Array.isArray(req.session.flashes)) req.session.flashes = [];
  req.session.flashes.push({ category, message });
}

export function consumeFlashes(req) {
  if (!req.session || !Array.isArray(req.session.flashes)) return [];
  const items = req.session.flashes;
  req.session.flashes = [];
  return items;
}

export function validateAudioUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (value.length > 500) return null;
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.toLowerCase();
    const approved =
      hostname === "res.cloudinary.com" ||
      hostname.endsWith(".public.blob.vercel-storage.com");
    const validExt = /\.(mp3|m4a|ogg|wav)$/i.test(parsed.pathname);
    if (
      parsed.protocol !== "https:" ||
      !approved ||
      parsed.username ||
      parsed.password ||
      parsed.port !== "" ||
      parsed.hash !== "" ||
      !validExt
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

export function parseYouTubeId(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== "https:" ||
      !YOUTUBE_HOSTS.has(host) ||
      parsed.username ||
      parsed.password ||
      parsed.port !== ""
    ) {
      return null;
    }
    const parts = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
    let candidate = null;
    if (host.endsWith("youtu.be")) {
      candidate = parts.length === 1 ? parts[0] : null;
    } else if (parsed.pathname === "/watch") {
      const vals = parsed.searchParams.getAll("v");
      candidate = vals.length === 1 ? vals[0] : null;
    } else if (parts.length === 2 && ["embed", "shorts", "live"].includes(parts[0])) {
      candidate = parts[1];
    }
    return candidate && YOUTUBE_ID_RE.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

const VIMEO_ID_RE = /^\d{5,12}$/;
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

export function parseVimeoId(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== "https:" ||
      !VIMEO_HOSTS.has(host) ||
      parsed.username ||
      parsed.password ||
      parsed.port !== ""
    ) {
      return null;
    }
    const parts = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
    let candidate = null;
    if (host === "player.vimeo.com" && parts[0] === "video" && parts[1]) {
      candidate = parts[1];
    } else if (parts.length >= 1) {
      candidate = parts[parts.length - 1];
    }
    return candidate && VIMEO_ID_RE.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function parseVideoSource(url) {
  const cleaned = String(url || "").trim();
  const yt = parseYouTubeId(cleaned);
  if (yt) return { source_type: "youtube", video_id: yt };
  const vm = parseVimeoId(cleaned);
  if (vm) return { source_type: "vimeo", video_id: vm };
  return null;
}

export function validateEnrollmentUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (value.length > 500) return null;
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

