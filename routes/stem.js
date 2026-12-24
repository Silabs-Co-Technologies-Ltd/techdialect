import express from "express";
import {
  LESSONS,
  LESSON_BY_SLUG,
  PATHWAYS,
  PATHWAY_BY_SLUG,
} from "../data/catalog.js";
import { store } from "../lib/store.js";

const router = express.Router();

const PROGRESS_JS = `/* TechDialect learning progress is device-only. No cookies, accounts, or POST calls. */
(function () {
  "use strict";
  const completedKey = "techdialect-stem-progress-v1";
  const attemptsKey = "techdialect-stem-attempts-v1";
  function read(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "{}");
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch (_) { return {}; }
  }
  function summary(slug, completed, attempts) {
    const rows = Object.keys(completed).filter(function (key) {
      return key.startsWith(slug + "|") && completed[key] === true;
    });
    const stats = Object.entries(attempts).filter(function (entry) {
      return entry[0].startsWith(slug + "|") && entry[1] && typeof entry[1] === "object";
    });
    const counts = stats.reduce(function (out, entry) {
      out.total += Math.max(0, Number(entry[1].total) || 0);
      out.correct += Math.max(0, Number(entry[1].correct) || 0);
      return out;
    }, {total: 0, correct: 0});
    return {mastered: rows.length > 0, attempts: counts.total, correct: counts.correct};
  }
  function render() {
    const completed = read(completedKey);
    const attempts = read(attemptsKey);
    let mastered = 0;
    const cards = Array.from(document.querySelectorAll("[data-lesson]"));
    cards.forEach(function (card) {
      const current = summary(card.dataset.lesson, completed, attempts);
      if (current.mastered) mastered += 1;
      const indicator = card.querySelector(".progress-indicator");
      if (indicator) {
        indicator.textContent = current.mastered
          ? "Practiced successfully ✓"
          : current.attempts ? "Keep practicing · " + current.attempts + " attempts"
          : "Not practiced yet";
      }
    });
    const pathStatus = document.getElementById("pathway-progress");
    if (pathStatus) {
      pathStatus.textContent = mastered + " of " + cards.length +
        " lessons practiced successfully on this device";
    }
    const reportRows = Array.from(document.querySelectorAll("[data-report-row]"));
    let reportMastered = 0, reportAttempts = 0, reportCorrect = 0;
    reportRows.forEach(function (row) {
      const result = summary(row.dataset.slug, completed, attempts);
      if (result.mastered) reportMastered += 1;
      reportAttempts += result.attempts;
      reportCorrect += result.correct;
      const cell = row.querySelector("[data-report-status]");
      if (cell) cell.textContent = result.mastered
        ? "Practiced successfully"
        : result.attempts ? "Still practicing" : "Not practiced";
      const score = row.querySelector("[data-report-score]");
      if (score) score.textContent = result.correct + " / " + result.attempts;
    });
    const reportSummary = document.getElementById("report-summary");
    if (reportSummary) {
      reportSummary.textContent = reportMastered + " / " + reportRows.length +
        " lessons practiced successfully. " + reportCorrect + " correct answers out of " +
        reportAttempts + " local practice attempts.";
    }
    return {completed: completed, attempts: attempts};
  }
  function csvValue(value) {
    return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
  }
  const download = document.getElementById("download-progress");
  if (download) download.addEventListener("click", function () {
    const local = render();
    const rows = [
      ["Class", "Subject", "Lesson", "Practiced successfully", "Correct answers", "Attempts"]
    ];
    document.querySelectorAll("[data-report-row]").forEach(function (row) {
      const status = summary(row.dataset.slug, local.completed, local.attempts);
      rows.push([
        row.dataset.level, row.dataset.subject, row.dataset.title,
        status.mastered ? "Yes" : "No", status.correct, status.attempts
      ]);
    });
    const content = rows.map(function (row) {
      return row.map(csvValue).join(",");
    }).join("\\r\\n");
    const file = new Blob(["\\uFEFF", content], {type: "text/csv;charset=utf-8"});
    const link = document.createElement("a");
    const url = URL.createObjectURL(file);
    link.href = url;
    link.download = "techdialect-device-learning-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  });
  const clear = document.getElementById("reset-device-progress");
  if (clear) clear.addEventListener("click", function () {
    if (!window.confirm("Clear learning progress and assessment attempts from this device?")) return;
    try {
      localStorage.removeItem(completedKey);
      localStorage.removeItem(attemptsKey);
    } catch (_) {}
    render();
  });
  render();
})();`;

const SW_JS = `const CACHE_NAME = "techdialect-stem-v5";
const PRECACHE = ["/learn/", "/learn/adults", "/learn/progress", "/learn/progress.js",
  ${PATHWAYS.map((p) => JSON.stringify("/learn/path/" + p.slug)).join(", ")},
  ${LESSONS.map((l) => JSON.stringify("/learn/" + l.slug)).join(", ")}];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(PRECACHE))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) =>
    Promise.all(names.filter((name) =>
      name.startsWith("techdialect-stem-") && name !== CACHE_NAME)
      .map((name) => caches.delete(name)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin ||
      !url.pathname.startsWith("/learn/") || url.pathname === "/learn/sw.js") return;
  event.respondWith(
    fetch(req).then((response) => {
      if (response.ok && response.type === "basic") {
        const saved = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(req, saved)));
      }
      return response;
    }).catch(() => caches.match(req).then((saved) => saved || caches.match("/learn/")))
  );
});`;

function availableLanguages() {
  return [...store.getLangNames()].sort();
}

router.get("/", (_req, res) => {
  res.render("stem_index", {
    pageTitle: "Learn",
    lesson: null,
    schoolLessons: LESSONS.filter((x) => x.level !== "Adult Education"),
    schoolPathways: PATHWAYS.filter((x) => x.level !== "Adult Education"),
  });
});

router.get("/adults", (req, res) => {
  const languages = availableLanguages();
  const selectedLang = String(req.query.language || "").trim();
  if (selectedLang && !languages.includes(selectedLang)) {
    return res.status(400).send("Invalid language");
  }
  res.render("stem_adults", {
    pathways: PATHWAYS.filter((p) => p.level === "Adult Education"),
    lessons: LESSONS.filter((l) => l.level === "Adult Education"),
    languages,
    selectedLang,
  });
});

router.get("/path/:path_slug", (req, res) => {
  const pathway = PATHWAY_BY_SLUG[req.params.path_slug];
  if (!pathway) return res.status(404).send("Pathway not found");
  const selectedLang = String(req.query.language || "").trim();
  if (selectedLang && !availableLanguages().includes(selectedLang)) {
    return res.status(400).send("Invalid language");
  }
  res.render("stem_path", {
    pathway,
    lessons: pathway.lesson_slugs.map((slug) => LESSON_BY_SLUG[slug]),
    selectedLang,
  });
});

router.get("/progress", (_req, res) => {
  res.render("stem_progress", {
    pathways: PATHWAYS,
    lessonMap: LESSON_BY_SLUG,
  });
});

router.get("/progress.js", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.type("application/javascript").send(PROGRESS_JS);
});

router.get("/sw.js", (_req, res) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Service-Worker-Allowed", "/learn/");
  res.type("application/javascript").send(SW_JS);
});

router.get("/:slug", (req, res) => {
  const lesson = LESSON_BY_SLUG[req.params.slug];
  if (!lesson) return res.status(404).send("Lesson not found");
  const languages = availableLanguages();
  const selectedLang = String(req.query.language || "").trim();
  if (selectedLang && !languages.includes(selectedLang)) {
    return res.status(400).send("Invalid language");
  }
  const term = store.getReviewedTerm(lesson.concept, selectedLang);
  let edition = null;
  let editionChoices = [];
  let localSteps = [];
  let localTask = "";
  if (selectedLang) {
    edition = store.getPublishedEdition(lesson.slug, selectedLang);
    if (edition) {
      editionChoices = JSON.parse(edition.options_json || "[]");
      localSteps = JSON.parse(edition.steps_json || "[]");
      localTask = edition.task_text || "";
    }
  }
  const tutorials = store.getVideosForLesson(lesson.slug);
  res.render("stem_index", {
    pageTitle: lesson.title,
    lesson,
    languages,
    selectedLang,
    term,
    edition,
    editionChoices,
    localSteps,
    localTask,
    tutorials,
  });
});

export default router;
