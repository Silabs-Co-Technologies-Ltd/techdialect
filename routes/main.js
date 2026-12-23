import path from "node:path";
import bcrypt from "bcryptjs";
import express from "express";
import multer from "multer";
import {
  BADGE_LEVELS,
  CATEGORIES,
  MAX_INPUT_CHARS,
  getBadge,
} from "../data/catalog.js";
import { parseCsv, toCsv } from "../lib/csv.js";
import { consumeFlashes, ensureCsrf, flash, requireCsrf } from "../lib/security.js";
import { store } from "../lib/store.js";
import { isAiActive, translateArticle, translateText } from "../lib/translator.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
});

const DAILY_GOAL = () => Math.max(1, Number(process.env.DAILY_GOAL || "20") || 20);
const DEFAULT_ADMIN_USERNAME = () => process.env.BOOTSTRAP_ADMIN_USERNAME || "";

function currentUser(req) {
  return req.session?.userId ? store.getUser(req.session.userId) : null;
}

function loginRequired(req, res, next) {
  if (!req.session?.userId) {
    flash(req, "warning", "Please log in.");
    return res.redirect("/login");
  }
  const u = currentUser(req);
  if (!u || !u.approved) {
    req.session.destroy(() => {});
    return res.redirect("/login");
  }
  req.currentUser = u;
  next();
}

function adminRequired(req, res, next) {
  if (!req.currentUser || req.currentUser.role !== "admin") {
    flash(req, "danger", "Admin access required.");
    return res.redirect("/dashboard");
  }
  next();
}

function renderDashboard(req, res, { result = null, lastQuery = "", lang = null } = {}) {
  const languages = store.getApprovedLanguages();
  const langNames = languages.map((l) => l.name);
  let selectedLang = lang || req.session.selectedLang || "Tiv";
  if (!langNames.includes(selectedLang)) {
    selectedLang = langNames[0] || "";
  }
  const user = req.currentUser;
  const contrib = store.getUserContribCount(user.id);
  const badge = getBadge(contrib);
  const todayDate = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  res.render("dashboard", {
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
    result,
    lastQuery,
    lastCat: req.session.lastCategory || "General",
    selectedLang,
    languages,
    langCounts: store.getLangCounts(),
    categories: CATEGORIES,
    todayC: store.getTodayCount(),
    dailyGoal: DAILY_GOAL(),
    streak: store.getStreak(),
    totalCount: store.countTranslations(),
    tDays: store.getTotalDays(),
    todayDate,
    recentEntries: store.getTranslations({ lang: selectedLang, limit: 50 }),
    coverageRows: store.getCoverage(selectedLang),
    leaderboard: store.getLeaderboard(),
    aiActive: isAiActive(),
    maxChars: MAX_INPUT_CHARS,
    user,
    contribCount: contrib,
    badgeEmoji: badge.emoji,
    badgeLabel: badge.label,
    badgeColour: badge.colour,
    unreadMsgs: user.role === "admin" ? store.getUnreadCount() : 0,
    userPhoto: store.getPhoto(user.id),
  });
}

// ── Landing & Docs & Manifest ────────────────────────────────────────────────
router.get("/", (_req, res) => res.render("landing"));
router.get("/docs", (_req, res) => res.render("docs"));
router.get("/manifest.json", (_req, res) => {
  res.sendFile(path.resolve(process.cwd(), "manifest.json"));
});

// ── Auth Routes ──────────────────────────────────────────────────────────────
router.get("/login", (req, res) => {
  if (req.session?.userId) return res.redirect("/dashboard");
  res.render("auth", {
    pageTitle: "Login",
    mode: "login",
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
  });
});

router.post("/login", requireCsrf, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const u = store.getUserByName(username);
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    flash(req, "danger", "Invalid username or password.");
    return res.redirect("/login");
  }
  if (!u.approved) {
    flash(req, "warning", "Your account is awaiting admin approval.");
    return res.redirect("/login");
  }
  req.session.regenerate((err) => {
    if (err) {
      flash(req, "danger", "Could not start session.");
      return res.redirect("/login");
    }
    req.session.userId = u.id;
    req.session.username = u.username;
    req.session.role = u.role;
    flash(req, "success", `Welcome back, ${u.username}!`);
    res.redirect("/dashboard");
  });
});

router.get("/register", (req, res) => {
  if (req.session?.userId) return res.redirect("/dashboard");
  res.render("auth", {
    pageTitle: "Register",
    mode: "register",
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
  });
});

router.post("/register", requireCsrf, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const confirm = String(req.body.confirm || "");
  if (!username || !email || !password) {
    flash(req, "danger", "All fields are required.");
    return res.redirect("/register");
  }
  if (!/^[\w.-]{3,40}$/.test(username)) {
    flash(req, "danger", "Username must be 3 to 40 letters, numbers, dots, dashes or underscores.");
    return res.redirect("/register");
  }
  if (password !== confirm) {
    flash(req, "danger", "Passwords do not match.");
    return res.redirect("/register");
  }
  if (password.length < 12 || password.length > 256) {
    flash(req, "danger", "Password must be 12 to 256 characters.");
    return res.redirect("/register");
  }
  try {
    const passwordHash = await bcrypt.hash(password, 10);
    store.createUser({ username, email, passwordHash, role: "user", approved: 0 });
    flash(req, "success", "Account created! An admin will approve it shortly. You'll be able to log in once approved.");
    return res.redirect("/login");
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT") {
      flash(req, "danger", "Username or email already exists.");
      return res.redirect("/register");
    }
    throw err;
  }
});

router.post("/logout", requireCsrf, (req, res) => {
  req.session.destroy(() => {
    res.redirect("/login");
  });
});

router.post("/change_password", loginRequired, requireCsrf, async (req, res) => {
  const u = req.currentUser;
  const currentPw = String(req.body.current_password || "");
  const newPw = String(req.body.new_password || "");
  const confirmPw = String(req.body.confirm_password || "");
  if (!(await bcrypt.compare(currentPw, u.password_hash))) {
    flash(req, "danger", "Current password is incorrect.");
  } else if (newPw.length < 12 || newPw.length > 256) {
    flash(req, "danger", "New password must be 12 to 256 characters.");
  } else if (newPw !== confirmPw) {
    flash(req, "danger", "New passwords do not match.");
  } else {
    store.updatePassword(u.id, await bcrypt.hash(newPw, 10));
    req.session.destroy(() => res.redirect("/login"));
    return;
  }
  res.redirect("/dashboard");
});

// ── Badges & Profile Photo ───────────────────────────────────────────────────
router.get("/badge/:username", (req, res) => {
  const username = req.params.username;
  const u = store.getUserByName(username);
  if (!u || !u.approved) return res.status(404).send("User not found.");
  const contrib = store.getUserContribCount(u.id);
  const badge = getBadge(contrib);
  const langBreakdown = store.getUserLangBreakdown(u.id, 6);
  let nextAt = null, nextLabel = null, nextEmoji = null, nextColour = badge.colour;
  for (const lvl of [...BADGE_LEVELS].reverse()) {
    if (contrib < lvl.threshold) {
      nextAt = lvl.threshold;
      nextEmoji = lvl.emoji;
      nextLabel = lvl.label;
      nextColour = lvl.colour;
    }
  }
  res.render("badge", {
    username,
    contribCount: contrib,
    badgeEmoji: badge.emoji,
    badgeLabel: badge.label,
    badgeColour: badge.colour,
    langBreakdown,
    nextAt,
    nextLabel,
    nextEmoji,
    nextColour,
    userPhoto: store.getPhoto(u.id),
  });
});

router.get("/badge/:username/download", (req, res) => {
  const username = req.params.username;
  const u = store.getUserByName(username);
  if (!u || !u.approved) return res.status(404).send("User not found.");
  const contrib = store.getUserContribCount(u.id);
  const badge = getBadge(contrib);
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420" viewBox="0 0 600 420">
    <rect width="600" height="420" rx="24" fill="#0a0f1e" stroke="${badge.colour}" stroke-width="4"/>
    <text x="300" y="62" text-anchor="middle" fill="${badge.colour}" font-family="Segoe UI,system-ui,sans-serif" font-size="22" font-weight="800" letter-spacing="3">TECHDIALECT</text>
    <text x="300" y="88" text-anchor="middle" fill="#6b7280" font-family="Segoe UI,system-ui,sans-serif" font-size="13" letter-spacing="2">TECHNOLOGIA OMNIBUS</text>
    <circle cx="300" cy="172" r="54" fill="#141e32" stroke="${badge.colour}" stroke-width="4"/>
    <text x="300" y="190" text-anchor="middle" fill="${badge.colour}" font-family="Segoe UI,system-ui,sans-serif" font-size="48" font-weight="900">${esc(badge.label[0].toUpperCase())}</text>
    <text x="300" y="274" text-anchor="middle" fill="${badge.colour}" font-family="Segoe UI,system-ui,sans-serif" font-size="28" font-weight="900">${esc(badge.label)} Contributor</text>
    <text x="300" y="314" text-anchor="middle" fill="#ffffff" font-family="Segoe UI,system-ui,sans-serif" font-size="22" font-weight="700">${esc(username)}</text>
    <text x="300" y="352" text-anchor="middle" fill="#9ca3af" font-family="Segoe UI,system-ui,sans-serif" font-size="16">${contrib} translation${contrib !== 1 ? "s" : ""} contributed</text>
    <text x="300" y="392" text-anchor="middle" fill="${badge.colour}" font-family="Segoe UI,system-ui,sans-serif" font-size="12" font-weight="700" letter-spacing="1.5">A PRODUCT OF SILABS.COM.NG</text>
  </svg>`;
  res.setHeader("Content-Disposition", `attachment; filename="techdialect_badge_${username.replace(/[^\w.-]/g, "_")}.svg"`);
  res.type("image/svg+xml").send(svg);
});

router.post("/profile", loginRequired, upload.single("photo"), requireCsrf, (req, res) => {
  if (!req.file) {
    flash(req, "warning", "No file selected.");
    return res.redirect("/dashboard");
  }
  if (req.file.size > 2 * 1024 * 1024) {
    flash(req, "danger", "Photo must be under 2 MB.");
    return res.redirect("/dashboard");
  }
  store.setPhoto(req.currentUser.id, req.file.buffer.toString("base64"));
  flash(req, "success", "Profile photo updated!");
  res.redirect("/dashboard");
});

// ── Main Workspace Routes ────────────────────────────────────────────────────
router.get("/dashboard", loginRequired, (req, res) => {
  const langNames = store.getLangNames();
  let lang = String(req.query.lang || req.session.selectedLang || "Tiv");
  if (!langNames.has(lang)) lang = [...langNames][0] || "Tiv";
  req.session.selectedLang = lang;
  renderDashboard(req, res, { lang });
});

router.post("/translate", loginRequired, requireCsrf, async (req, res) => {
  const english = String(req.body.english_text || "").trim();
  const lang = String(req.body.target_lang || req.session.selectedLang || "Tiv");
  req.session.selectedLang = lang;
  const result = await translateText(english, lang);
  renderDashboard(req, res, { result, lastQuery: english, lang });
});

router.post("/add", loginRequired, requireCsrf, (req, res) => {
  const english = String(req.body.english_text || "").trim();
  const local = String(req.body.local_text || "").trim();
  const lang = String(req.body.target_lang || req.session.selectedLang || "Tiv");
  const category = String(req.body.category || "General").trim();
  if (!english || !local) {
    flash(req, "warning", "Both English and translation are required.");
    return res.redirect("/dashboard");
  }
  const added = store.insertTranslation({
    english,
    local,
    lang,
    category,
    source: "manual",
    addedBy: req.currentUser.id,
  });
  if (added) {
    req.session.lastCategory = category;
    req.session.selectedLang = lang;
    flash(req, "success", `Submitted "${english}" → "${local}" for review before public use.`);
  } else {
    flash(req, "info", `"${english}" already exists in ${lang}.`);
  }
  res.redirect(`/dashboard?lang=${encodeURIComponent(lang)}`);
});

router.post("/save", loginRequired, requireCsrf, (req, res) => {
  const english = String(req.body.english_text || "").trim();
  const local = String(req.body.local_text || "").trim();
  const lang = String(req.body.target_lang || req.session.selectedLang || "Tiv");
  const category = String(req.body.category || "General").trim();
  const added = store.insertTranslation({
    english,
    local,
    lang,
    category,
    source: "ai",
    addedBy: req.currentUser.id,
  });
  if (added) {
    flash(req, "success", `Saved AI suggestion for review: "${english}". It is not yet verified.`);
  } else {
    flash(req, "info", `"${english}" already exists in ${lang}.`);
  }
  req.session.selectedLang = lang;
  res.redirect(`/dashboard?lang=${encodeURIComponent(lang)}`);
});

router.post("/translations/:tid/edit", loginRequired, requireCsrf, (req, res) => {
  const local = String(req.body.local_text || "").trim();
  let category = String(req.body.category || "General").trim();
  if (!local) {
    flash(req, "warning", "Translation text cannot be empty.");
    return res.redirect(`/dashboard?lang=${encodeURIComponent(req.session.selectedLang || "Tiv")}`);
  }
  if (!CATEGORIES.includes(category)) category = "General";
  const updatedLang = store.updateTranslation(req.params.tid, local, category, req.currentUser);
  if (updatedLang === null) {
    flash(req, "danger", "Translation not found.");
    return res.redirect(`/dashboard?lang=${encodeURIComponent(req.session.selectedLang || "Tiv")}`);
  }
  if (updatedLang === false) {
    flash(req, "danger", "You can only edit your own translations (unless you are admin).");
    return res.redirect(`/dashboard?lang=${encodeURIComponent(req.session.selectedLang || "Tiv")}`);
  }
  req.session.selectedLang = updatedLang;
  flash(req, "success", "✅ Translation updated.");
  res.redirect(`/dashboard?lang=${encodeURIComponent(updatedLang)}`);
});

router.post("/upload_csv", loginRequired, upload.single("csv_file"), requireCsrf, (req, res) => {
  const defaultLang = String(req.body.target_lang || req.session.selectedLang || "Tiv");
  if (!req.file) {
    flash(req, "warning", "No file selected.");
    return res.redirect("/dashboard");
  }
  const approvedLangs = store.getLangNames();
  const isAdmin = req.currentUser.role === "admin";
  try {
    const rows = parseCsv(req.file.buffer.toString("utf8"));
    let added = 0, dupes = 0, bad = 0, seeded = 0;
    for (const row of rows) {
      const eng = String(row.english_text || "").trim();
      const loc = String(row.local_text || "").trim();
      let cat = String(row.category || "General").trim();
      let lang = String(row.target_lang || defaultLang).trim();
      if (!eng) { bad++; continue; }
      if (!CATEGORIES.includes(cat)) cat = "General";
      if (!loc && isAdmin) {
        for (const langName of approvedLangs) {
          if (store.insertTranslation({
            english: eng, local: "[PENDING]", lang: langName, category: cat,
            source: "csv_seed_admin", addedBy: req.currentUser.id, allowUpdatePending: false,
          })) seeded++;
          else dupes++;
        }
        continue;
      }
      if (!loc) { bad++; continue; }
      if (!approvedLangs.has(lang)) lang = defaultLang;
      if (store.insertTranslation({
        english: eng, local: loc, lang, category: cat,
        source: "csv", addedBy: req.currentUser.id,
      })) added++;
      else dupes++;
    }
    let msg = `Upload done: ${added} translations added, ${dupes} duplicates skipped`;
    if (seeded) msg += `, ${seeded} admin seed rows created as [PENDING] across all languages`;
    msg += bad ? `, ${bad} incomplete rows skipped.` : ".";
    flash(req, added ? "success" : "warning", msg);
  } catch (err) {
    flash(req, "danger", `CSV error: ${err.message}`);
  }
  req.session.selectedLang = defaultLang;
  res.redirect(`/dashboard?lang=${encodeURIComponent(defaultLang)}`);
});

router.get("/export_csv", loginRequired, (req, res) => {
  let langFilter = String(req.query.lang || "").trim() || null;
  if (langFilter && !store.getLangNames().has(langFilter)) langFilter = null;
  const rows = store.getTranslations({ lang: langFilter });
  const csv = toCsv(
    ["id", "english_text", "local_text", "target_lang", "category", "source", "contributor", "created_at"],
    rows.map((r) => [r.id, r.english_text, r.local_text, r.target_lang, r.category, r.source, r.contributor || "", r.created_at])
  );
  const fname = langFilter
    ? `techdialect_${langFilter.toLowerCase().replace(/\s+/g, "_")}.csv`
    : "techdialect_all_languages.csv";
  res.setHeader("Content-Disposition", `attachment; filename=${fname}`);
  res.type("text/csv; charset=utf-8").send(csv);
});

router.post("/translate_article", loginRequired, requireCsrf, async (req, res) => {
  const text = String(req.body?.text || "").trim();
  const lang = String(req.body?.lang || req.session.selectedLang || "Tiv").trim();
  res.json(await translateArticle(text, lang));
});

// ── Language Proposals & Contact ─────────────────────────────────────────────
router.get("/languages/propose", loginRequired, (req, res) => {
  res.render("propose_lang", { csrf: ensureCsrf(req), flashes: consumeFlashes(req) });
});

router.post("/languages/propose", loginRequired, requireCsrf, (req, res) => {
  const rawName = String(req.body.name || "").trim();
  const name = rawName.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  const nllbCode = String(req.body.nllb_code || "").trim() || null;
  if (!name) {
    flash(req, "danger", "Language name is required.");
    return res.redirect("/languages/propose");
  }
  try {
    store.proposeLanguage({ name, nllbCode, addedBy: req.currentUser.id });
    flash(req, "success", `'${name}' submitted for admin review. It will appear once approved.`);
    res.redirect("/dashboard");
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT") {
      flash(req, "warning", `'${name}' already exists.`);
      return res.redirect("/languages/propose");
    }
    throw err;
  }
});

router.get("/contact", loginRequired, (req, res) => {
  res.render("contact", {
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
    username: req.currentUser.username,
  });
});

router.post("/contact", loginRequired, requireCsrf, (req, res) => {
  const subject = String(req.body.subject || "").trim();
  const body = String(req.body.body || "").trim();
  if (!subject || !body) {
    flash(req, "danger", "Both subject and message are required.");
    return res.redirect("/contact");
  }
  if (body.length > 2000) {
    flash(req, "danger", "Message too long (max 2000 characters).");
    return res.redirect("/contact");
  }
  store.sendMessage(req.currentUser.id, subject, body);
  flash(req, "success", "Your message has been sent to the admin team. We'll follow up if needed.");
  res.redirect("/dashboard");
});

// ── Admin Routes ─────────────────────────────────────────────────────────────
router.get("/admin", loginRequired, adminRequired, (req, res) => {
  const allUsers = store.getAllUsers();
  const userContrib = store.getUserContribCountsMap();
  const userBadges = {};
  for (const usr of allUsers) {
    const badge = getBadge(userContrib[usr.id] || 0);
    userBadges[usr.id] = { slug: badge.slug, emoji: badge.emoji, label: badge.label, colour: badge.colour };
  }
  res.render("admin", {
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
    pendingUsers: store.getPendingUsers(),
    allUsers,
    pendingLangs: store.getPendingLanguages(),
    allLangs: store.getAllLanguages(),
    langCounts: store.getLangCounts(),
    userContrib,
    messagesList: store.getMessages(),
    unreadCount: store.getUnreadCount(),
    pendingTranslations: store.getPendingTranslations(),
    userBadges,
    user: req.currentUser,
    defaultAdminUsername: DEFAULT_ADMIN_USERNAME(),
  });
});

router.post("/admin/approve/:uid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const u = store.approveUser(req.params.uid);
  if (u) flash(req, "success", `✅ ${u.username} approved.`);
  res.redirect("/admin");
});

router.post("/admin/reject/:uid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const u = store.rejectUser(req.params.uid);
  if (u) flash(req, "warning", `❌ ${u.username} rejected.`);
  res.redirect("/admin");
});

router.post("/admin/approve_lang/:lid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const row = store.approveLanguage(req.params.lid);
  if (row) flash(req, "success", `✅ Language '${row.name}' is now live.`);
  res.redirect("/admin");
});

router.post("/admin/reject_lang/:lid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const row = store.rejectLanguage(req.params.lid);
  if (row) flash(req, "warning", `Language '${row.name}' rejected.`);
  res.redirect("/admin");
});

router.post("/admin/promote/:uid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const u = store.setUserRole(req.params.uid, "admin");
  if (u) flash(req, "success", `✅ ${u.username} has been promoted to Admin.`);
  res.redirect("/admin");
});

router.post("/admin/demote/:uid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const u = store.getUser(req.params.uid);
  if (u) {
    if (u.username === DEFAULT_ADMIN_USERNAME()) {
      flash(req, "danger", "❌ Cannot demote the primary system admin.");
    } else {
      store.setUserRole(u.id, "user");
      flash(req, "warning", `⚠️ ${u.username} has been demoted to User.`);
    }
  }
  res.redirect("/admin");
});

router.post("/admin/messages/read/:mid", loginRequired, adminRequired, requireCsrf, (req, res) => {
  store.markMessageRead(req.params.mid);
  flash(req, "success", "Message marked as read.");
  res.redirect("/admin");
});

router.post("/admin/messages/mark_all_read", loginRequired, adminRequired, requireCsrf, (req, res) => {
  store.markAllMessagesRead();
  flash(req, "success", "All messages marked as read.");
  res.redirect("/admin");
});

router.get("/admin/messages/export", loginRequired, adminRequired, (_req, res) => {
  const rows = store.getMessages();
  const csv = toCsv(
    ["id", "from_user", "subject", "body", "sent_at", "read_at"],
    rows.map((r) => [r.id, r.username || "", r.subject, r.body, r.created_at, r.read_at || ""])
  );
  res.setHeader("Content-Disposition", "attachment; filename=techdialect_messages.csv");
  res.type("text/csv; charset=utf-8").send(csv);
});

router.post("/admin/messages/clear_old", loginRequired, adminRequired, requireCsrf, (req, res) => {
  const n = store.deleteOldMessages(7);
  flash(req, "success", `Deleted ${n} message(s) older than 7 days.`);
  res.redirect("/admin");
});

router.post("/admin/translations/:tid/approve", loginRequired, adminRequired, requireCsrf, (req, res) => {
  store.reviewTranslation(req.params.tid, "verified", req.currentUser.id);
  flash(req, "success", "Translation approved and marked as verified.");
  res.redirect("/admin");
});

router.post("/admin/translations/:tid/reject", loginRequired, adminRequired, requireCsrf, (req, res) => {
  store.reviewTranslation(req.params.tid, "rejected", req.currentUser.id);
  flash(req, "warning", "Translation marked as rejected.");
  res.redirect("/admin");
});

// ── Public REST API ──────────────────────────────────────────────────────────
router.get("/api/translate", async (req, res) => {
  const text = String(req.query.text || "").trim();
  const lang = String(req.query.lang || "Tiv").trim();
  res.json(await translateText(text, lang));
});

router.get("/api/languages", (_req, res) => {
  const lc = store.getLangCounts();
  res.json({
    languages: store.getApprovedLanguages().map((l) => ({
      name: l.name,
      nllb_code: l.nllb_code,
      count: lc[l.name] || 0,
    })),
  });
});

router.get("/api/stats", (_req, res) => {
  res.json({
    total_terms: store.countTranslations(),
    today_count: store.getTodayCount(),
    daily_goal: DAILY_GOAL(),
    streak_days: store.getStreak(),
    total_days: store.getTotalDays(),
    ai_active: isAiActive(),
    languages: store.getLangCounts(),
  });
});

router.get("/api/coverage", (req, res) => {
  const lang = String(req.query.lang || "Tiv");
  res.json({ lang, coverage: store.getCoverage(lang) });
});

router.post("/api/translate_article", async (req, res) => {
  const text = String(req.body?.text || "").trim();
  const lang = String(req.body?.lang || "Tiv").trim();
  res.json(await translateArticle(text, lang));
});

router.get("/api/badge/:username", (req, res) => {
  const username = req.params.username;
  const u = store.getUserByName(username);
  if (!u || !u.approved) return res.status(404).json({ error: "User not found" });
  const contrib = store.getUserContribCount(u.id);
  const badge = getBadge(contrib);
  res.json({
    username,
    contributions: contrib,
    badge: { slug: badge.slug, emoji: badge.emoji, label: badge.label, colour: badge.colour },
  });
});

export default router;
