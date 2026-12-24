import express from "express";
import { ADULT_LEVEL, LESSON_BY_SLUG } from "../data/catalog.js";
import { consumeFlashes, ensureCsrf, flash, parseYouTubeId, requireCsrf } from "../lib/security.js";
import { store } from "../lib/store.js";

export const videosRouter = express.Router();
export const videoAdminRouter = express.Router();

const PLAYER_JS = `(function () {
  "use strict";
  document.addEventListener("click", function (event) {
    const button = event.target.closest("button[data-youtube-id]");
    if (!button) return;
    const id = button.dataset.youtubeId || "";
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
    const parent = button.closest("[data-video-player]");
    if (!parent || parent.dataset.loaded === "yes") return;
    const frame = document.createElement("iframe");
    frame.src = "https://www.youtube-nocookie.com/embed/" + id;
    frame.title = button.getAttribute("aria-label") || "YouTube tutorial";
    frame.loading = "lazy";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.allow = "encrypted-media; picture-in-picture";
    frame.allowFullscreen = true;
    parent.dataset.loaded = "yes";
    parent.replaceChildren(frame);
  });
})();`;

function getVideoLanguages() {
  return [...new Set(["English", ...store.getLangNames()])].sort();
}

function requireAdmin(req, res, next) {
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  if (!user || !user.approved || user.role !== "admin") {
    return res.status(403).send("Admin access required");
  }
  req.currentUser = user;
  next();
}

function parseFields(body) {
  const title = String(body.title || "").trim();
  const description = String(body.description || "").trim();
  const link = String(body.youtube_url || "").trim();
  const language = String(body.language || "").trim();
  const lessonSlug = String(body.lesson_slug || "").trim();
  const videoId = parseYouTubeId(link);
  if (
    !videoId ||
    !title ||
    !language ||
    title.length > 140 ||
    description.length > 1600 ||
    !getVideoLanguages().includes(language) ||
    (lessonSlug && !LESSON_BY_SLUG[lessonSlug])
  ) {
    return null;
  }
  return { video_id: videoId, title, description, language, lesson_slug: lessonSlug };
}

videosRouter.get("/", (req, res) => {
  let selectedLevel = String(req.query.level || "").trim();
  if (selectedLevel === "Adult Education") selectedLevel = ADULT_LEVEL;
  const selectedLanguage = String(req.query.language || "").trim();
  const levels = [...new Set(Object.values(LESSON_BY_SLUG).map((l) => l.level))].sort();
  const languages = getVideoLanguages();
  if ((selectedLevel && !levels.includes(selectedLevel)) || (selectedLanguage && !languages.includes(selectedLanguage))) {
    return res.status(400).send("Invalid filter");
  }
  const videos = store.getVideosPublic({
    level: selectedLevel,
    language: selectedLanguage,
    lessonBySlug: LESSON_BY_SLUG,
  });
  res.render("videos_public", {
    videos,
    lessons: LESSON_BY_SLUG,
    selectedLevel,
    selectedLanguage,
    levels,
    languages,
  });
});

videosRouter.get("/embed.js", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.type("application/javascript").send(PLAYER_JS);
});

videoAdminRouter.get("/", requireAdmin, (req, res) => {
  res.render("videos_admin", {
    videos: store.getAllVideos(),
    lessons: LESSON_BY_SLUG,
    csrf: ensureCsrf(req),
    languages: getVideoLanguages(),
    flashes: consumeFlashes(req),
  });
});

videoAdminRouter.post("/create", requireAdmin, requireCsrf, (req, res) => {
  const fields = parseFields(req.body);
  if (!fields) {
    return res.status(400).send("Invalid tutorial. Use a YouTube video link, approved language and optional lesson.");
  }
  if (store.findVideoByYoutubeId(fields.video_id)) {
    return res.status(409).send("This YouTube video is already in your library");
  }
  store.createVideo({ ...fields, actorId: req.currentUser.id });
  flash(req, "success", "Video saved as draft. Publish it when ready.");
  res.redirect("/admin/videos/");
});

videoAdminRouter.post("/:id/edit", requireAdmin, requireCsrf, (req, res) => {
  const id = Number(req.params.id);
  const fields = parseFields(req.body);
  if (!fields) {
    return res.status(400).send("Invalid tutorial. Use a YouTube video link, approved language and optional lesson.");
  }
  if (store.findVideoByYoutubeId(fields.video_id, id)) {
    return res.status(409).send("This YouTube video is already assigned to another tutorial");
  }
  const updated = store.updateVideo(id, { ...fields, actorId: req.currentUser.id });
  if (!updated) return res.status(404).send("Tutorial not found");
  flash(req, "success", "Tutorial updated. It is a draft until published again.");
  res.redirect("/admin/videos/");
});

videoAdminRouter.post("/:id/visibility", requireAdmin, requireCsrf, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || "");
  if (!["published", "hidden"].includes(status)) return res.status(400).send("Invalid status");
  const updated = store.setVideoStatus(id, status, req.currentUser.id);
  if (!updated) return res.status(404).send("Tutorial not found");
  flash(req, "success", `Tutorial is now ${status}.`);
  res.redirect("/admin/videos/");
});
