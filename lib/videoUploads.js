import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VIDEO_UPLOAD_DIR = path.resolve(__dirname, "..", "data", "uploads", "videos");
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

export const SAFE_VIDEO_NAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm|mov|ogg)$/;

const EXT_MIME_MAP = new Map([
  [".mp4", "video/mp4"],
  [".webm", "video/webm"],
  [".mov", "video/quicktime"],
  [".ogg", "video/ogg"],
]);

const ALLOWED_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/ogg",
  "application/ogg",
]);

function ensureDir() {
  fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
}

export function resolveSafeVideoPath(fileName) {
  const cleaned = String(fileName || "").trim();
  if (!SAFE_VIDEO_NAME_RE.test(cleaned)) return null;
  const resolved = path.resolve(VIDEO_UPLOAD_DIR, cleaned);
  if (!resolved.startsWith(VIDEO_UPLOAD_DIR + path.sep)) return null;
  return resolved;
}

export function removeUploadedVideoFile(fileName) {
  const target = resolveSafeVideoPath(fileName);
  if (!target) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // Ignore cleanup errors on already-removed files.
  }
}

export function hasValidVideoSignature(filePath, ext) {
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    if (bytesRead < 8) return false;
    if (ext === ".mp4" || ext === ".mov") {
      return buf.subarray(4, 8).toString("ascii") === "ftyp";
    }
    if (ext === ".webm") {
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    if (ext === ".ogg") {
      return buf.subarray(0, 4).toString("ascii") === "OggS";
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      ensureDir();
      cb(null, VIDEO_UPLOAD_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    const safeExt = EXT_MIME_MAP.has(ext) ? ext : ".mp4";
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

export const videoUploadMiddleware = multer({
  storage,
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (!EXT_MIME_MAP.has(ext) || !ALLOWED_MIMES.has(mime)) {
      return cb(new Error("Only MP4, WebM, MOV, or OGG video files are allowed."));
    }
    cb(null, true);
  },
});

export function canonicalMimeForExt(ext) {
  return EXT_MIME_MAP.get(ext) || "video/mp4";
}
