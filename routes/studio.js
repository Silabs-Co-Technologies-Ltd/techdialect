import express from "express";
import { ADULT_LEVEL, LESSONS, LESSON_BY_SLUG, SPECIALTIES } from "../data/catalog.js";
import { ensureCsrf, requireCsrf, validateAudioUrl } from "../lib/security.js";
import { store } from "../lib/store.js";

const router = express.Router();

function requireApproved(req, res, next) {
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  if (!user || !user.approved) return res.status(403).send("Approved account required");
  req.currentUser = user;
  next();
}

// ── STEM Editorial Lesson Studio ─────────────────────────────────────────────
router.get("/lessons/", requireApproved, (req, res) => {
  const user = req.currentUser;
  const isAdmin = user.role === "admin";
  const canScience = store.hasSpecialty(user, "science");
  const canLanguage = store.hasSpecialty(user, "language");
  const editions = store.getEditionsForUser(user);

  let editDraft = null;
  if (req.query.edit !== undefined) {
    const editId = Number(req.query.edit);
    const candidate = store.getEdition(editId);
    if (!candidate || candidate.created_by !== user.id || candidate.published_at) {
      return res.status(404).send("Draft not found");
    }
    editDraft = candidate;
  }

  res.render("lesson_editor", {
    csrf: ensureCsrf(req),
    lessons: LESSONS,
    sourceLessonsJson: JSON.stringify(LESSON_BY_SLUG).replace(/</g, "\\u003c"),
    editions,
    isAdmin,
    actorId: user.id,
    editDraft,
    prefillSteps: editDraft ? JSON.parse(editDraft.steps_json || "[]").join("\n") : "",
    prefillOptions: editDraft ? JSON.parse(editDraft.options_json || "[]").join("\n") : "",
    languages: [...store.getLangNames()].sort(),
    canScience,
    canLanguage,
  });
});

router.post("/lessons/save", requireApproved, requireCsrf, (req, res) => {
  const slug = String(req.body.lesson_slug || "");
  const language = String(req.body.language || "").trim();
  const dialect = String(req.body.dialect || "").trim();
  const explanation = String(req.body.explanation || "").trim();
  const example = String(req.body.example_text || "").trim();
  const question = String(req.body.question || "").trim();
  const options = String(req.body.options || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const steps = String(req.body.steps_text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const task = String(req.body.task_text || "").trim();
  const audioUrl = validateAudioUrl(req.body.audio_url);

  if (
    !LESSON_BY_SLUG[slug] ||
    audioUrl === null ||
    !store.getLangNames().has(language) ||
    !explanation || !example || !question ||
    options.length !== 3 ||
    language.length > 100 || dialect.length > 100 ||
    explanation.length > 3000 || example.length > 1000 ||
    question.length > 500 || task.length > 600 ||
    steps.length > 8 ||
    options.some((x) => x.length > 250) ||
    steps.some((x) => x.length > 300)
  ) {
    return res.status(400).send("Invalid lesson edition");
  }
  if (LESSON_BY_SLUG[slug].level === ADULT_LEVEL && (!steps.length || !task)) {
    return res.status(400).send("Everyday technology lessons need reviewed practical steps and an activity.");
  }

  const result = store.saveEdition(
    {
      lesson_slug: slug,
      language,
      dialect,
      explanation,
      example_text: example,
      question,
      options,
      steps,
      task_text: task,
      audio_url: audioUrl,
    },
    req.currentUser.id
  );
  if (result.error) return res.status(result.error).send(result.message);
  res.redirect("/studio/lessons/");
});

router.post("/lessons/:id/:kind", requireApproved, requireCsrf, (req, res) => {
  const user = req.currentUser;
  const kind = req.params.kind;
  const row = store.getEdition(req.params.id);
  if (!row || row.published_at) return res.status(404).send("Edition not found");

  if (kind === "science" || kind === "language") {
    if (!store.hasSpecialty(user, kind)) {
      return res.status(403).send("Specialist reviewer assignment required.");
    }
    const other = kind === "science" ? "language_reviewed_by" : "science_reviewed_by";
    if (row.created_by === user.id || row[other] === user.id) {
      return res.status(403).send("Author and reviewers must be different people.");
    }
    const col = kind === "science" ? "science_reviewed_by" : "language_reviewed_by";
    if (row[col]) {
      return res.status(409).send("This lesson has already been reviewed for that specialty.");
    }
    row[col] = user.id;
  } else if (kind === "publish") {
    if (user.role !== "admin") return res.status(403).send("Admin access required");
    if (!row.science_reviewed_by || !row.language_reviewed_by) {
      return res.status(409).send("Two independent reviews are required.");
    }
    row.published_by = user.id;
    row.published_at = new Date().toISOString();
  } else {
    return res.status(404).send("Unknown action");
  }
  res.redirect("/studio/lessons/");
});

// ── Specialist Reviewer Assignments ──────────────────────────────────────────
router.get("/reviewers/", requireApproved, (req, res) => {
  if (req.currentUser.role !== "admin") return res.status(403).send("Admin access required");
  const users = store.getAllUsers().filter((u) => u.approved === 1).sort((a, b) => a.username.localeCompare(b.username));
  res.render("reviewers", {
    csrf: ensureCsrf(req),
    users,
    assignments: store.getReviewerAssignments(),
  });
});

router.post("/reviewers/update", requireApproved, requireCsrf, (req, res) => {
  if (req.currentUser.role !== "admin") return res.status(403).send("Admin access required");
  const userId = Number(req.body.user_id);
  const specialty = String(req.body.specialty || "");
  const decision = String(req.body.decision || "");
  if (!Number.isInteger(userId) || userId <= 0 || !SPECIALTIES.has(specialty) || !["grant", "revoke"].includes(decision)) {
    return res.status(400).send("Invalid assignment");
  }
  const user = store.getUser(userId);
  if (!user || !user.approved) {
    return res.status(404).send("Account must be approved before assigning review privileges");
  }
  store.setReviewerRole(userId, specialty, decision, req.currentUser.id);
  res.redirect("/studio/reviewers/");
});

export default router;
