import express from "express";
import { consumeFlashes, ensureCsrf, flash, requireCsrf } from "../lib/security.js";
import { store } from "../lib/store.js";

const router = express.Router();

function requireApproved(req, res, next) {
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  if (!user || !user.approved) return res.status(403).send("Approved account required");
  req.currentUser = user;
  next();
}

router.get("/", requireApproved, (req, res) => {
  const isAdmin = req.currentUser.role === "admin";
  res.render("data_studio", {
    csrf: ensureCsrf(req),
    languages: [...store.getLangNames()].sort(),
    rows: isAdmin ? store.getPendingSubmissions() : [],
    approved: isAdmin ? store.getApprovedUnpublishedSubmissions() : [],
    isAdmin,
    flashes: consumeFlashes(req),
  });
});

router.post("/submit", requireApproved, requireCsrf, (req, res) => {
  const english = String(req.body.english_text || "").trim();
  const local = String(req.body.local_text || "").trim();
  const language = String(req.body.language || "").trim();
  const dialect = String(req.body.dialect || "").trim();
  const context = String(req.body.context || "").trim();
  const sourceNote = String(req.body.source_note || "").trim();
  if (
    !english || !local || !context || !sourceNote ||
    !store.getLangNames().has(language) ||
    english.length > 250 || local.length > 500 || dialect.length > 100 ||
    context.length > 1000 || sourceNote.length > 300
  ) {
    return res.status(400).send("Invalid submission");
  }
  store.createSubmission({
    english_text: english,
    local_text: local,
    language,
    dialect,
    context,
    source_note: sourceNote,
    contributor_id: req.currentUser.id,
  });
  flash(req, "success", "Submitted for language review. It is not published yet.");
  res.redirect("/data/");
});

router.post("/review/:id", requireApproved, requireCsrf, (req, res) => {
  if (req.currentUser.role !== "admin") return res.status(403).send("Admin access required");
  const decision = String(req.body.decision || "");
  if (!["approved", "rejected"].includes(decision)) return res.status(400).send("Invalid decision");
  const row = store.reviewSubmission(req.params.id, decision, req.currentUser.id);
  if (!row) return res.status(404).send("Pending submission not found");
  flash(req, "success", "Review decision saved. Approved submissions require explicit publishing later.");
  res.redirect("/data/");
});

router.post("/publish/:id", requireApproved, requireCsrf, (req, res) => {
  if (req.currentUser.role !== "admin") return res.status(403).send("Admin access required");
  const pub = store.publishTerm(req.params.id, req.currentUser.id);
  if (!pub) return res.status(409).send("Term must be approved before publication");
  res.redirect("/data/");
});

router.get("/terms", (req, res) => {
  const language = String(req.query.language || "").trim();
  if (language.length > 100) return res.status(400).send("Invalid language");
  const terms = store.getPublicTerms(language);
  res.json({ terms, count: terms.length });
});

export default router;
