/**
 * In-memory data store replacing SQLite / Turso for AI Studio Node.js runtime.
 * Data resets when the container restarts.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import {
  CATEGORIES,
  STARTER_LANGUAGES,
  SPECIALTIES,
  getBadge,
  normalizeEnglishText,
} from "../data/catalog.js";
import { FIRST_USERS } from "../data/first_users.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_TRANSLATIONS_PATH = path.join(__dirname, "..", "data", "seed_translations.json");

const nowIso = () => new Date().toISOString();
const todayIso = () => new Date().toISOString().slice(0, 10);

export const PREMIUM_VIDEO_TARGET = Math.max(
  1,
  Math.min(50, Number.parseInt(process.env.PREMIUM_VIDEO_TARGET || "5", 10) || 5)
);

class Store {
  constructor() {
    this.nextIds = {
      users: 1,
      languages: 1,
      translations: 1,
      messages: 1,
      submissions: 1,
      editions: 1,
      videos: 1,
      courses: 1,
      courseModules: 1,
    };
    this.users = new Map();
    this.languages = new Map();
    this.translations = new Map();
    this.dailyLog = new Map();
    this.messages = new Map();
    this.languageSubmissions = new Map();
    this.publishedTerms = new Map(); // submission_id -> { submission_id, publisher_id, published_at }
    this.reviewerRoles = new Map(); // `${user_id}:${specialty}` -> record
    this.stemEditions = new Map();
    this.videoTutorials = new Map();
    this.courses = new Map();
    this.courseModules = new Map();
    this.loginTokens = new Map(); // sha256(token) -> { token_hash, user_id, created_by, created_at, expires_at, used_at }
    this.auditLog = [];

    this.seed();
  }

  seed() {
    for (const lang of STARTER_LANGUAGES) {
      const id = this.nextIds.languages++;
      this.languages.set(id, {
        id,
        name: lang.name,
        nllb_code: lang.nllb_code,
        added_by: null,
        approved: 1,
        created_at: nowIso(),
      });
    }

    const adminUser = process.env.BOOTSTRAP_ADMIN_USERNAME || "";
    const adminPass = process.env.BOOTSTRAP_ADMIN_PASSWORD || "";
    const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@localhost.invalid";
    if (adminUser && adminPass && adminPass.length >= 12) {
      this.createUser({
        username: adminUser,
        email: adminEmail,
        passwordHash: bcrypt.hashSync(adminPass, 10),
        role: "admin",
        approved: 1,
      });
    }

    this.seedFirstUsers();
    this.seedTranslations();
  }

  seedFirstUsers() {
    let maxId = 0;
    for (const seedUser of FIRST_USERS) {
      const email = String(seedUser.email || "").trim().toLowerCase();
      if (!email || this.getUserByEmail(email) || this.getUserByName(seedUser.username)) continue;
      const id = seedUser.id;
      if (id > maxId) maxId = id;
      this.users.set(id, {
        id,
        username: seedUser.username,
        email,
        password_hash: null,
        needs_password_setup: true,
        role: seedUser.role === "admin" ? "admin" : "user",
        approved: 1,
        is_first_user: true,
        historical_contrib: Math.max(0, Number(seedUser.historical_contrib) || 0),
        invite_sent_at: null,
        profile_photo: null,
        created_at: seedUser.created_at || nowIso(),
      });
    }
    if (this.nextIds.users <= maxId) {
      this.nextIds.users = maxId + 1;
    }
  }

  seedTranslations() {
    let rows;
    try {
      rows = JSON.parse(fs.readFileSync(SEED_TRANSLATIONS_PATH, "utf8"));
    } catch {
      return;
    }
    if (!Array.isArray(rows)) return;

    const validLangs = this.getLangNames();
    const validCats = new Set(CATEGORIES);
    const seen = new Set();

    for (const row of rows) {
      const english = String(row?.english_text || "").trim();
      const lang = String(row?.target_lang || "").trim();
      const norm = normalizeEnglishText(english);
      if (!norm || !validLangs.has(lang)) continue;

      const key = `${norm}\0${lang}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const rawLocal = String(row?.local_text || "").trim();
      const isPending = !rawLocal || rawLocal.toUpperCase() === "[PENDING]";
      const local = isPending ? "[PENDING]" : rawLocal;
      const category = validCats.has(String(row?.category || "").trim())
        ? String(row.category).trim()
        : "General";
      const source = String(row?.source || "seed").trim() || "seed";
      const created_at = String(row?.created_at || "").trim() || nowIso();

      const id = this.nextIds.translations++;
      this.translations.set(id, {
        id,
        english_text: english,
        english_norm: norm,
        local_text: local,
        target_lang: lang,
        category,
        source,
        quality_status: isPending ? "pending_review" : "verified",
        confidence: null,
        verified_by: null,
        verified_at: isPending ? null : created_at,
        added_by: null,
        created_at,
      });
    }
  }

  // ── Users ───────────────────────────────────────────────────────────────────
  createUser({
    username,
    email,
    passwordHash,
    role = "user",
    approved = 0,
    isFirstUser = false,
    historicalContrib = 0,
  }) {
    const normEmail = String(email || "").trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.username.toLowerCase() === String(username || "").toLowerCase() || u.email.toLowerCase() === normEmail) {
        const err = new Error("UNIQUE constraint failed: users");
        err.code = "SQLITE_CONSTRAINT";
        throw err;
      }
    }
    const id = this.nextIds.users++;
    const user = {
      id,
      username,
      email: normEmail,
      password_hash: passwordHash,
      needs_password_setup: !passwordHash,
      role,
      approved,
      is_first_user: Boolean(isFirstUser),
      historical_contrib: Math.max(0, Number(historicalContrib) || 0),
      invite_sent_at: null,
      profile_photo: null,
      created_at: nowIso(),
    };
    this.users.set(id, user);
    return user;
  }

  getUser(id) {
    return this.users.get(Number(id)) || null;
  }

  getUserByName(username) {
    const target = String(username || "").trim();
    for (const u of this.users.values()) {
      if (u.username === target) return u;
    }
    return null;
  }

  getUserByEmail(email) {
    const target = String(email || "").trim().toLowerCase();
    if (!target) return null;
    for (const u of this.users.values()) {
      if (u.email.toLowerCase() === target) return u;
    }
    return null;
  }

  getUserByIdentifier(identifier) {
    const raw = String(identifier || "").trim();
    if (!raw) return null;
    const exact = this.getUserByName(raw);
    if (exact) return exact;
    const byEmail = this.getUserByEmail(raw);
    if (byEmail) return byEmail;
    const lower = raw.toLowerCase();
    for (const u of this.users.values()) {
      if (u.username.toLowerCase() === lower) return u;
    }
    return null;
  }

  getFirstUsers() {
    return [...this.users.values()]
      .filter((u) => u.is_first_user)
      .sort((a, b) => a.id - b.id);
  }

  markInviteSent(uid) {
    const u = this.getUser(uid);
    if (!u) return null;
    u.invite_sent_at = nowIso();
    return u;
  }

  getPendingUsers() {
    return [...this.users.values()]
      .filter((u) => !u.approved && u.role === "user")
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  getAllUsers() {
    return [...this.users.values()].sort((a, b) => {
      if (b.approved !== a.approved) return b.approved - a.approved;
      return b.created_at.localeCompare(a.created_at);
    });
  }

  approveUser(uid) {
    const u = this.getUser(uid);
    if (!u) return null;
    u.approved = 1;
    return u;
  }

  rejectUser(uid) {
    const u = this.getUser(uid);
    if (!u || u.role === "admin") return null;
    this.users.delete(u.id);
    return u;
  }

  setUserRole(uid, role) {
    const u = this.getUser(uid);
    if (!u) return null;
    u.role = role;
    return u;
  }

  isEnvAdminConfigured() {
    const adminUser = process.env.BOOTSTRAP_ADMIN_USERNAME || "";
    const adminPass = process.env.BOOTSTRAP_ADMIN_PASSWORD || "";
    return Boolean(adminUser && adminPass && adminPass.length >= 12);
  }

  countAdmins() {
    let count = 0;
    for (const u of this.users.values()) {
      if (u.role === "admin" && u.approved === 1) count++;
    }
    return count;
  }

  hasAdmin() {
    return this.countAdmins() > 0;
  }

  hasPasswordAdmin() {
    for (const u of this.users.values()) {
      if (u.role === "admin" && u.approved === 1 && u.password_hash) return true;
    }
    return false;
  }

  // ── One-time Magic Login Tokens ─────────────────────────────────────────────
  hashLoginToken(rawToken) {
    return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
  }

  createLoginToken(userId, { createdBy = null, ttlMinutes = 60 } = {}) {
    const uid = Number(userId);
    const u = this.getUser(uid);
    if (!u || !u.approved) return null;

    // Revoke any previous unused login links for this user
    const now = Date.now();
    for (const [k, rec] of this.loginTokens.entries()) {
      if (rec.user_id === uid || Date.parse(rec.expires_at) <= now) {
        this.loginTokens.delete(k);
      }
    }

    const safeTtl = Math.max(5, Math.min(10080, Number.parseInt(String(ttlMinutes), 10) || 60));
    const token = crypto.randomBytes(32).toString("base64url");
    const hash = this.hashLoginToken(token);
    const expiresAt = new Date(now + safeTtl * 60 * 1000).toISOString();

    this.loginTokens.set(hash, {
      token_hash: hash,
      user_id: uid,
      created_by: createdBy,
      created_at: nowIso(),
      expires_at: expiresAt,
      used_at: null,
    });

    return { token, expires_at: expiresAt, ttl_minutes: safeTtl };
  }

  findLoginTokenRecord(rawToken) {
    const raw = String(rawToken || "").trim();
    if (!raw || raw.length < 20 || raw.length > 200) return null;
    const candidateHash = this.hashLoginToken(raw);
    const candidateBuf = Buffer.from(candidateHash, "hex");
    for (const rec of this.loginTokens.values()) {
      const recBuf = Buffer.from(rec.token_hash, "hex");
      if (recBuf.length === candidateBuf.length && crypto.timingSafeEqual(recBuf, candidateBuf)) {
        return rec;
      }
    }
    return null;
  }

  peekLoginToken(rawToken) {
    const rec = this.findLoginTokenRecord(rawToken);
    if (!rec || rec.used_at) return null;
    if (Date.parse(rec.expires_at) <= Date.now()) return null;
    const user = this.getUser(rec.user_id);
    if (!user || !user.approved) return null;
    return { record: rec, user };
  }

  consumeLoginToken(rawToken) {
    const found = this.peekLoginToken(rawToken);
    if (!found) return null;
    found.record.used_at = nowIso();
    return found.user;
  }

  logAdminAction({ actorId = null, actorName = "system", action, target = "", outcome = "ok" }) {
    this.auditLog.unshift({
      at: nowIso(),
      actor_id: actorId,
      actor_name: String(actorName || "system").slice(0, 60),
      action: String(action || "").slice(0, 80),
      target: String(target || "").slice(0, 120),
      outcome: String(outcome || "ok").slice(0, 30),
    });
    if (this.auditLog.length > 200) {
      this.auditLog.length = 200;
    }
  }

  getAuditLog(limit = 50) {
    return this.auditLog.slice(0, limit);
  }

  updatePassword(uid, passwordHash) {
    const u = this.getUser(uid);
    if (!u) return false;
    u.password_hash = passwordHash;
    u.needs_password_setup = false;
    return true;
  }

  setPhoto(uid, b64) {
    const u = this.getUser(uid);
    if (!u) return false;
    u.profile_photo = b64;
    return true;
  }

  getPhoto(uid) {
    const u = this.getUser(uid);
    return u?.profile_photo || null;
  }

  // ── Languages ───────────────────────────────────────────────────────────────
  getApprovedLanguages() {
    return [...this.languages.values()]
      .filter((l) => l.approved === 1)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  getAllLanguages() {
    return [...this.languages.values()]
      .map((l) => ({
        ...l,
        proposer: l.added_by ? this.getUser(l.added_by)?.username || null : null,
      }))
      .sort((a, b) => {
        if (b.approved !== a.approved) return b.approved - a.approved;
        return a.name.localeCompare(b.name);
      });
  }

  getPendingLanguages() {
    return this.getAllLanguages().filter((l) => l.approved === 0);
  }

  getLangNames() {
    return new Set(this.getApprovedLanguages().map((l) => l.name));
  }

  getNllbCode(lang) {
    for (const l of this.languages.values()) {
      if (l.name === lang && l.approved === 1) return l.nllb_code || null;
    }
    return null;
  }

  proposeLanguage({ name, nllbCode, addedBy }) {
    for (const l of this.languages.values()) {
      if (l.name.toLowerCase() === name.toLowerCase()) {
        const err = new Error("UNIQUE constraint failed: languages");
        err.code = "SQLITE_CONSTRAINT";
        throw err;
      }
    }
    const id = this.nextIds.languages++;
    const row = {
      id,
      name,
      nllb_code: nllbCode || null,
      added_by: addedBy,
      approved: 0,
      created_at: nowIso(),
    };
    this.languages.set(id, row);
    return row;
  }

  approveLanguage(lid) {
    const l = this.languages.get(Number(lid));
    if (!l) return null;
    l.approved = 1;
    return l;
  }

  rejectLanguage(lid) {
    const l = this.languages.get(Number(lid));
    if (!l) return null;
    this.languages.delete(l.id);
    return l;
  }

  // ── Translations ────────────────────────────────────────────────────────────
  getTranslations({ lang = null, category = null, limit = null, addedBy = null } = {}) {
    let rows = [...this.translations.values()];
    if (lang) rows = rows.filter((t) => t.target_lang === lang);
    if (category) rows = rows.filter((t) => t.category === category);
    if (addedBy) rows = rows.filter((t) => t.added_by === Number(addedBy));
    rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (limit) rows = rows.slice(0, Number(limit));
    return rows.map((t) => ({
      ...t,
      contributor: t.added_by ? this.getUser(t.added_by)?.username || null : null,
    }));
  }

  findExact(english, lang) {
    const norm = normalizeEnglishText(english);
    for (const t of this.translations.values()) {
      if (
        t.english_norm === norm &&
        t.target_lang === lang &&
        t.quality_status === "verified" &&
        t.local_text !== "[PENDING]"
      ) {
        return t;
      }
    }
    return null;
  }

  getVerifiedByLang(lang) {
    return [...this.translations.values()].filter(
      (t) =>
        t.target_lang === lang &&
        t.quality_status === "verified" &&
        t.local_text &&
        t.local_text !== "[PENDING]"
    );
  }

  getFuzzyCandidates(englishNorm, lang, limit = 500) {
    const verified = this.getVerifiedByLang(lang);
    if (verified.length <= limit) return verified;

    const tokens = englishNorm.split(" ").filter((tok) => tok.length >= 2);
    const prefix3 = englishNorm.slice(0, 3);
    const queryGrams = new Set();
    const padded = ` ${englishNorm} `;
    for (let i = 0; i <= padded.length - 3; i++) {
      queryGrams.add(padded.slice(i, i + 3));
    }

    const scored = [];
    for (const row of verified) {
      let hits = 0;
      const tNorm = row.english_norm || "";
      if (prefix3 && tNorm.startsWith(prefix3)) hits += 3;
      if (tokens.length) {
        for (const tok of tokens) {
          if (tNorm.includes(tok)) hits += 2;
        }
      }
      if (queryGrams.size && hits === 0) {
        const tPad = ` ${tNorm} `;
        for (let i = 0; i <= tPad.length - 3; i++) {
          if (queryGrams.has(tPad.slice(i, i + 3))) {
            hits += 1;
            if (hits >= 4) break;
          }
        }
      }
      if (hits > 0) scored.push({ row, hits });
    }
    scored.sort((a, b) => b.hits - a.hits);
    if (scored.length > 0) return scored.slice(0, limit).map((s) => s.row);
    return verified
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, Math.min(limit, 200));
  }

  insertTranslation({
    english,
    local,
    lang,
    category = "General",
    source = "manual",
    addedBy = null,
    allowUpdatePending = true,
  }) {
    const cleaned = String(english || "").trim();
    const norm = normalizeEnglishText(cleaned);
    if (!norm) return false;

    for (const existing of this.translations.values()) {
      if (existing.english_norm === norm && existing.target_lang === lang) {
        if (allowUpdatePending && existing.local_text === "[PENDING]") {
          existing.local_text = String(local || "").trim();
          existing.category = category || "General";
          existing.source = source;
          existing.quality_status = "pending_review";
          existing.verified_by = null;
          existing.verified_at = null;
          existing.added_by = addedBy;
          existing.created_at = nowIso();
          return true;
        }
        return false;
      }
    }

    const id = this.nextIds.translations++;
    this.translations.set(id, {
      id,
      english_text: cleaned,
      english_norm: norm,
      local_text: String(local || "").trim(),
      target_lang: lang,
      category: category || "General",
      source,
      quality_status: "pending_review",
      confidence: null,
      verified_by: null,
      verified_at: null,
      added_by: addedBy,
      created_at: nowIso(),
    });
    const today = todayIso();
    this.dailyLog.set(today, (this.dailyLog.get(today) || 0) + 1);
    return true;
  }

  updateTranslation(tid, local, category, user) {
    const row = this.translations.get(Number(tid));
    if (!row) return null;
    if (!user) return false;
    const canEdit = user.role === "admin" || row.added_by === user.id;
    if (!canEdit) return false;
    row.local_text = String(local || "").trim();
    row.category = category || "General";
    row.source = "manual_edit";
    row.quality_status = "pending_review";
    row.verified_by = null;
    row.verified_at = null;
    row.created_at = nowIso();
    return row.target_lang;
  }

  countTranslations({ lang = null, category = null } = {}) {
    let rows = [...this.translations.values()];
    if (lang) rows = rows.filter((t) => t.target_lang === lang);
    if (category) rows = rows.filter((t) => t.category === category);
    return rows.length;
  }

  getLangCounts() {
    const counts = {};
    for (const t of this.translations.values()) {
      counts[t.target_lang] = (counts[t.target_lang] || 0) + 1;
    }
    return counts;
  }

  getCoverage(lang) {
    const counts = {};
    for (const t of this.translations.values()) {
      if (t.target_lang === lang) {
        counts[t.category] = (counts[t.category] || 0) + 1;
      }
    }
    return CATEGORIES.map((category) => ({
      category,
      count: counts[category] || 0,
    })).sort((a, b) => a.count - b.count);
  }

  getPendingTranslations(limit = 200) {
    return [...this.translations.values()]
      .filter(
        (t) =>
          t.quality_status === "pending_review" &&
          t.local_text &&
          t.local_text !== "[PENDING]"
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((t) => ({
        ...t,
        contributor: t.added_by ? this.getUser(t.added_by)?.username || null : null,
      }));
  }

  reviewTranslation(tid, status, reviewerId) {
    const row = this.translations.get(Number(tid));
    if (!row) return false;
    if (status === "verified" || status === "rejected") {
      row.quality_status = status;
      row.verified_by = reviewerId;
      row.verified_at = nowIso();
      return true;
    }
    return false;
  }

  getUserContribCount(uid) {
    const u = this.getUser(uid);
    let count = Math.max(0, Number(u?.historical_contrib) || 0);
    for (const t of this.translations.values()) {
      if (t.added_by === Number(uid)) count++;
    }
    return count;
  }

  getUserContribCountsMap() {
    const map = {};
    for (const u of this.users.values()) {
      if (u.historical_contrib > 0) {
        map[u.id] = u.historical_contrib;
      }
    }
    for (const t of this.translations.values()) {
      if (t.added_by != null) {
        map[t.added_by] = (map[t.added_by] || 0) + 1;
      }
    }
    return map;
  }

  getUserLangBreakdown(uid, limit = 6) {
    const counts = {};
    for (const t of this.translations.values()) {
      if (t.added_by === Number(uid)) {
        counts[t.target_lang] = (counts[t.target_lang] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit);
  }

  getLeaderboard(limit = 10) {
    const counts = this.getUserContribCountsMap();
    return [...this.users.values()]
      .filter((u) => u.approved === 1)
      .map((u) => {
        const cnt = counts[u.id] || 0;
        const badge = getBadge(cnt);
        return {
          id: u.id,
          username: u.username,
          cnt,
          badge_slug: badge.slug,
          badge_emoji: badge.emoji,
          badge_label: badge.label,
          badge_colour: badge.colour,
        };
      })
      .sort((a, b) => b.cnt - a.cnt)
      .slice(0, limit);
  }

  // ── Daily Stats ─────────────────────────────────────────────────────────────
  getTodayCount() {
    return this.dailyLog.get(todayIso()) || 0;
  }

  getStreak() {
    const dates = [...this.dailyLog.entries()]
      .filter(([, count]) => count > 0)
      .map(([date]) => date)
      .sort()
      .reverse();
    if (dates.length === 0) return 0;
    const today = new Date(todayIso() + "T00:00:00Z");
    const mostRecent = new Date(dates[0] + "T00:00:00Z");
    const diffDays = (today - mostRecent) / 86400000;
    if (diffDays > 1) return 0;
    let streak = 0;
    let check = today;
    for (const iso of dates) {
      const d = new Date(iso + "T00:00:00Z");
      if ((check - d) / 86400000 <= 1) {
        streak++;
        check = new Date(d.getTime() - 86400000);
      } else {
        break;
      }
    }
    return streak;
  }

  getTotalDays() {
    let count = 0;
    for (const c of this.dailyLog.values()) {
      if (c > 0) count++;
    }
    return count;
  }

  // ── Messages ────────────────────────────────────────────────────────────────
  sendMessage(userId, subject, body) {
    const id = this.nextIds.messages++;
    const msg = {
      id,
      user_id: userId,
      subject: String(subject || "").trim(),
      body: String(body || "").trim(),
      created_at: nowIso(),
      read_at: null,
    };
    this.messages.set(id, msg);
    return msg;
  }

  getMessages(unreadOnly = false) {
    let rows = [...this.messages.values()];
    if (unreadOnly) rows = rows.filter((m) => !m.read_at);
    return rows
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((m) => ({
        ...m,
        username: this.getUser(m.user_id)?.username || null,
      }));
  }

  markMessageRead(mid) {
    const m = this.messages.get(Number(mid));
    if (m) m.read_at = nowIso();
  }

  markAllMessagesRead() {
    const ts = nowIso();
    for (const m of this.messages.values()) {
      if (!m.read_at) m.read_at = ts;
    }
  }

  deleteOldMessages(days = 7) {
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    let removed = 0;
    for (const [id, m] of this.messages.entries()) {
      if (m.created_at < cutoff) {
        this.messages.delete(id);
        removed++;
      }
    }
    return removed;
  }

  getUnreadCount() {
    let count = 0;
    for (const m of this.messages.values()) {
      if (!m.read_at) count++;
    }
    return count;
  }

  // ── Data Studio & Publishing ────────────────────────────────────────────────
  createSubmission({ english_text, local_text, language, dialect, context, source_note, contributor_id }) {
    const id = this.nextIds.submissions++;
    const row = {
      id,
      english_text,
      local_text,
      language,
      dialect: dialect || "",
      context,
      source_note,
      contributor_id,
      status: "pending",
      reviewer_id: null,
      reviewed_at: null,
      created_at: nowIso(),
    };
    this.languageSubmissions.set(id, row);
    return row;
  }

  getPendingSubmissions(limit = 100) {
    return [...this.languageSubmissions.values()]
      .filter((s) => s.status === "pending")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(0, limit);
  }

  getApprovedUnpublishedSubmissions(limit = 100) {
    return [...this.languageSubmissions.values()]
      .filter((s) => s.status === "approved" && !this.publishedTerms.has(s.id))
      .sort((a, b) => (a.reviewed_at || "").localeCompare(b.reviewed_at || ""))
      .slice(0, limit);
  }

  reviewSubmission(submissionId, decision, reviewerId) {
    const s = this.languageSubmissions.get(Number(submissionId));
    if (!s || s.status !== "pending") return null;
    s.status = decision;
    s.reviewer_id = reviewerId;
    s.reviewed_at = nowIso();
    return s;
  }

  publishTerm(submissionId, publisherId) {
    const id = Number(submissionId);
    const s = this.languageSubmissions.get(id);
    if (!s || s.status !== "approved") return null;
    if (!this.publishedTerms.has(id)) {
      this.publishedTerms.set(id, {
        submission_id: id,
        publisher_id: publisherId,
        published_at: nowIso(),
      });
    }
    return this.publishedTerms.get(id);
  }

  getPublicTerms(language = "") {
    let rows = [...this.publishedTerms.values()]
      .map((p) => {
        const s = this.languageSubmissions.get(p.submission_id);
        if (!s || s.status !== "approved") return null;
        return {
          id: s.id,
          english_text: s.english_text,
          local_text: s.local_text,
          language: s.language,
          dialect: s.dialect,
          context: s.context,
          published_at: p.published_at,
        };
      })
      .filter(Boolean);
    if (language) rows = rows.filter((r) => r.language === language);
    return rows
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .slice(0, 100)
      .map(({ published_at, ...rest }) => rest);
  }

  getReviewedTerm(concept, language) {
    if (!language) return null;
    const normConcept = String(concept || "").trim().toLowerCase();
    const matches = [...this.publishedTerms.values()]
      .map((p) => {
        const s = this.languageSubmissions.get(p.submission_id);
        if (!s || s.status !== "approved") return null;
        if (s.language !== language) return null;
        if (s.english_text.trim().toLowerCase() !== normConcept) return null;
        return { local_text: s.local_text, dialect: s.dialect, published_at: p.published_at };
      })
      .filter(Boolean)
      .sort((a, b) => b.published_at.localeCompare(a.published_at));
    return matches[0] || null;
  }

  // ── Reviewer Roles ──────────────────────────────────────────────────────────
  hasSpecialty(user, specialty) {
    if (!SPECIALTIES.has(specialty) || !user || !user.approved) return false;
    return this.reviewerRoles.has(`${user.id}:${specialty}`);
  }

  getReviewerAssignments() {
    return [...this.reviewerRoles.values()]
      .map((r) => ({
        ...r,
        username: this.getUser(r.user_id)?.username || "",
      }))
      .sort((a, b) => {
        const nameCmp = a.username.localeCompare(b.username);
        return nameCmp !== 0 ? nameCmp : a.specialty.localeCompare(b.specialty);
      });
  }

  setReviewerRole(userId, specialty, decision, grantedBy) {
    const key = `${userId}:${specialty}`;
    if (decision === "grant") {
      if (!this.reviewerRoles.has(key)) {
        this.reviewerRoles.set(key, {
          user_id: userId,
          specialty,
          granted_by: grantedBy,
          granted_at: nowIso(),
        });
      }
    } else {
      this.reviewerRoles.delete(key);
    }
  }

  // ── STEM Editorial Editions ─────────────────────────────────────────────────
  getEditionsForUser(user) {
    const isAdmin = user.role === "admin";
    const canSci = this.hasSpecialty(user, "science");
    const canLang = this.hasSpecialty(user, "language");
    let rows = [...this.stemEditions.values()];
    if (!isAdmin && !canSci && !canLang) {
      rows = rows.filter((e) => e.created_by === user.id);
    }
    return rows.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100);
  }

  getPublishedEdition(slug, language) {
    const matches = [...this.stemEditions.values()]
      .filter(
        (e) =>
          e.lesson_slug === slug &&
          e.language === language &&
          e.published_at &&
          e.science_reviewed_by &&
          e.language_reviewed_by
      )
      .sort((a, b) => {
        const da = a.dialect === "" ? 0 : 1;
        const db = b.dialect === "" ? 0 : 1;
        if (da !== db) return da - db;
        return b.id - a.id;
      });
    return matches[0] || null;
  }

  findEditionByKey(slug, language, dialect) {
    for (const e of this.stemEditions.values()) {
      if (e.lesson_slug === slug && e.language === language && e.dialect === dialect) {
        return e;
      }
    }
    return null;
  }

  getEdition(id) {
    return this.stemEditions.get(Number(id)) || null;
  }

  saveEdition(payload, userId) {
    const existing = this.findEditionByKey(payload.lesson_slug, payload.language, payload.dialect);
    if (existing) {
      if (existing.published_at) return { error: 409, message: "Published editions are immutable; create a new version in a future revision." };
      if (existing.created_by !== userId) return { error: 409, message: "This language and dialect already have an edition by another contributor." };
      Object.assign(existing, {
        explanation: payload.explanation,
        example_text: payload.example_text,
        question: payload.question,
        options_json: JSON.stringify(payload.options),
        steps_json: JSON.stringify(payload.steps),
        task_text: payload.task_text,
        audio_url: payload.audio_url,
        created_at: nowIso(),
        science_reviewed_by: null,
        language_reviewed_by: null,
      });
      return { edition: existing };
    }
    const id = this.nextIds.editions++;
    const edition = {
      id,
      lesson_slug: payload.lesson_slug,
      language: payload.language,
      dialect: payload.dialect,
      explanation: payload.explanation,
      example_text: payload.example_text,
      question: payload.question,
      options_json: JSON.stringify(payload.options),
      steps_json: JSON.stringify(payload.steps),
      task_text: payload.task_text,
      audio_url: payload.audio_url,
      created_by: userId,
      science_reviewed_by: null,
      language_reviewed_by: null,
      published_by: null,
      published_at: null,
      created_at: nowIso(),
    };
    this.stemEditions.set(id, edition);
    return { edition };
  }

  // ── Video Tutorials (YouTube, Vimeo, and Direct Uploads) ────────────────────
  hydrateVideo(v) {
    if (!v) return null;
    return {
      ...v,
      source_type: v.source_type || "youtube",
      creator_name: v.created_by ? this.getUser(v.created_by)?.username || "Contributor" : "TechDialect",
    };
  }

  getVideosPublic({ level = "", language = "", sourceType = "", lessonBySlug = {}, limit = 100 } = {}) {
    let rows = [...this.videoTutorials.values()].filter((v) => v.status === "published");
    if (language) rows = rows.filter((v) => v.language === language);
    if (sourceType) rows = rows.filter((v) => (v.source_type || "youtube") === sourceType);
    if (level) {
      const eligible = new Set(
        Object.values(lessonBySlug)
          .filter((l) => l.level === level)
          .map((l) => l.slug)
      );
      rows = rows.filter((v) => eligible.has(v.lesson_slug));
    }
    return rows
      .sort((a, b) => {
        const cmp = (b.published_at || "").localeCompare(a.published_at || "");
        return cmp !== 0 ? cmp : b.id - a.id;
      })
      .slice(0, limit)
      .map((v) => this.hydrateVideo(v));
  }

  getVideosForLesson(slug, limit = 6) {
    return [...this.videoTutorials.values()]
      .filter((v) => v.status === "published" && v.lesson_slug === slug)
      .sort((a, b) => {
        const cmp = (b.published_at || "").localeCompare(a.published_at || "");
        return cmp !== 0 ? cmp : b.id - a.id;
      })
      .slice(0, limit)
      .map((v) => this.hydrateVideo(v));
  }

  getVideosByUser(userId, limit = 200) {
    return [...this.videoTutorials.values()]
      .filter((v) => v.created_by === Number(userId))
      .sort((a, b) => {
        const cmp = b.created_at.localeCompare(a.created_at);
        return cmp !== 0 ? cmp : b.id - a.id;
      })
      .slice(0, limit)
      .map((v) => this.hydrateVideo(v));
  }

  getPublishedVideoCountByUser(userId) {
    let count = 0;
    for (const v of this.videoTutorials.values()) {
      if (v.created_by === Number(userId) && v.status === "published") count++;
    }
    return count;
  }

  getCreatorEligibility(user) {
    const publishedCount = user ? this.getPublishedVideoCountByUser(user.id) : 0;
    const isAdmin = Boolean(user && user.role === "admin");
    const target = PREMIUM_VIDEO_TARGET;
    const remaining = Math.max(0, target - publishedCount);
    const unlocked = isAdmin || publishedCount >= target;
    return {
      target,
      publishedCount,
      remaining,
      percent: Math.min(100, Math.round((publishedCount / target) * 100)),
      unlocked,
      isAdmin,
    };
  }

  getVideoById(id) {
    return this.hydrateVideo(this.videoTutorials.get(Number(id)) || null);
  }

  getAllVideos(limit = 200) {
    return [...this.videoTutorials.values()]
      .sort((a, b) => {
        const rank = (s) => (s === "pending_review" ? 0 : s === "draft" ? 1 : s === "published" ? 2 : 3);
        const rCmp = rank(a.status) - rank(b.status);
        if (rCmp !== 0) return rCmp;
        const cmp = b.created_at.localeCompare(a.created_at);
        return cmp !== 0 ? cmp : b.id - a.id;
      })
      .slice(0, limit)
      .map((v) => this.hydrateVideo(v));
  }

  findVideoByYoutubeId(videoId, excludeId = null) {
    return this.findVideoBySource("youtube", videoId, excludeId);
  }

  findVideoBySource(sourceType, videoId, excludeId = null) {
    if (!videoId) return null;
    for (const v of this.videoTutorials.values()) {
      if ((v.source_type || "youtube") === sourceType && v.video_id === videoId && v.id !== excludeId) {
        return v;
      }
    }
    return null;
  }

  createVideo({
    source_type = "youtube",
    video_id = "",
    file_name = "",
    mime_type = "",
    file_size = 0,
    title,
    description,
    language,
    lesson_slug = "",
    status = "draft",
    actorId,
  }) {
    const id = this.nextIds.videos++;
    const now = nowIso();
    const row = {
      id,
      source_type,
      video_id,
      file_name,
      mime_type,
      file_size,
      title,
      description,
      language,
      lesson_slug,
      status,
      created_by: actorId,
      updated_by: actorId,
      created_at: now,
      updated_at: now,
      published_at: status === "published" ? now : null,
    };
    this.videoTutorials.set(id, row);
    return this.hydrateVideo(row);
  }

  updateVideo(id, {
    source_type,
    video_id,
    file_name,
    mime_type,
    file_size,
    title,
    description,
    language,
    lesson_slug,
    status = "draft",
    actorId,
  }) {
    const row = this.videoTutorials.get(Number(id));
    if (!row) return null;
    if (source_type !== undefined) row.source_type = source_type;
    if (video_id !== undefined) row.video_id = video_id;
    if (file_name !== undefined) row.file_name = file_name;
    if (mime_type !== undefined) row.mime_type = mime_type;
    if (file_size !== undefined) row.file_size = file_size;
    row.title = title;
    row.description = description;
    row.language = language;
    row.lesson_slug = lesson_slug;
    row.status = status;
    row.published_at = status === "published" ? nowIso() : null;
    row.updated_by = actorId;
    row.updated_at = nowIso();
    return this.hydrateVideo(row);
  }

  setVideoStatus(id, status, actorId) {
    const row = this.videoTutorials.get(Number(id));
    if (!row) return null;
    const now = nowIso();
    row.status = status;
    row.published_at = status === "published" ? now : null;
    row.updated_by = actorId;
    row.updated_at = now;
    return this.hydrateVideo(row);
  }

  deleteVideo(id) {
    const row = this.videoTutorials.get(Number(id));
    if (!row) return null;
    this.videoTutorials.delete(row.id);
    for (const m of this.courseModules.values()) {
      if (m.video_tutorial_id === row.id) m.video_tutorial_id = null;
    }
    return row;
  }

  // ── Premium & Creator Courses ───────────────────────────────────────────────
  slugifyCourse(title) {
    const base = String(title || "course")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "course";
    let slug = base;
    let suffix = 2;
    const taken = new Set([...this.courses.values()].map((c) => c.slug));
    while (taken.has(slug)) {
      slug = `${base}-${suffix++}`;
    }
    return slug;
  }

  hydrateCourse(c) {
    if (!c) return null;
    const modules = [...this.courseModules.values()]
      .filter((m) => m.course_id === c.id)
      .sort((a, b) => a.position - b.position || a.id - b.id)
      .map((m) => ({
        ...m,
        video: m.video_tutorial_id ? this.getVideoById(m.video_tutorial_id) : null,
      }));
    return {
      ...c,
      creator_name: c.creator_id ? this.getUser(c.creator_id)?.username || "Creator" : "TechDialect",
      modules,
      module_count: modules.length,
    };
  }

  createCourse({ title, summary, language, category, price_ngn = 0, enroll_url = "", creatorId }) {
    const id = this.nextIds.courses++;
    const now = nowIso();
    const course = {
      id,
      slug: this.slugifyCourse(title),
      title,
      summary,
      language,
      category,
      price_ngn: Math.max(0, Math.round(Number(price_ngn) || 0)),
      enroll_url,
      creator_id: creatorId,
      status: "draft",
      created_at: now,
      updated_at: now,
      published_at: null,
    };
    this.courses.set(id, course);
    return this.hydrateCourse(course);
  }

  updateCourse(id, { title, summary, language, category, price_ngn, enroll_url }) {
    const course = this.courses.get(Number(id));
    if (!course) return null;
    course.title = title;
    course.summary = summary;
    course.language = language;
    course.category = category;
    course.price_ngn = Math.max(0, Math.round(Number(price_ngn) || 0));
    course.enroll_url = enroll_url;
    course.updated_at = nowIso();
    return this.hydrateCourse(course);
  }

  setCourseStatus(id, status) {
    const course = this.courses.get(Number(id));
    if (!course) return null;
    const now = nowIso();
    course.status = status;
    course.published_at = status === "published" ? now : null;
    course.updated_at = now;
    return this.hydrateCourse(course);
  }

  getCourseById(id) {
    return this.hydrateCourse(this.courses.get(Number(id)) || null);
  }

  getCourseBySlug(slug) {
    for (const c of this.courses.values()) {
      if (c.slug === slug) return this.hydrateCourse(c);
    }
    return null;
  }

  getCoursesByUser(userId) {
    return [...this.courses.values()]
      .filter((c) => c.creator_id === Number(userId))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((c) => this.hydrateCourse(c));
  }

  getPublicCourses({ language = "", pricing = "" } = {}) {
    let rows = [...this.courses.values()].filter((c) => c.status === "published");
    if (language) rows = rows.filter((c) => c.language === language);
    if (pricing === "free") rows = rows.filter((c) => c.price_ngn === 0);
    if (pricing === "premium") rows = rows.filter((c) => c.price_ngn > 0);
    return rows
      .sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""))
      .map((c) => this.hydrateCourse(c));
  }

  addCourseModule({ courseId, title, description, videoTutorialId = null, isPreview = false }) {
    const course = this.courses.get(Number(courseId));
    if (!course) return null;
    const existing = [...this.courseModules.values()].filter((m) => m.course_id === course.id);
    const id = this.nextIds.courseModules++;
    const mod = {
      id,
      course_id: course.id,
      position: existing.length + 1,
      title,
      description,
      video_tutorial_id: videoTutorialId ? Number(videoTutorialId) : null,
      is_preview: Boolean(isPreview),
      created_at: nowIso(),
    };
    this.courseModules.set(id, mod);
    course.updated_at = nowIso();
    return mod;
  }

  deleteCourseModule(courseId, moduleId) {
    const mod = this.courseModules.get(Number(moduleId));
    if (!mod || mod.course_id !== Number(courseId)) return false;
    this.courseModules.delete(mod.id);
    const rest = [...this.courseModules.values()]
      .filter((m) => m.course_id === Number(courseId))
      .sort((a, b) => a.position - b.position || a.id - b.id);
    rest.forEach((m, idx) => {
      m.position = idx + 1;
    });
    return true;
  }
}

export const store = new Store();
