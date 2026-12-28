import fs from "node:fs";
import path from "node:path";
import express from "express";
import { ADULT_LEVEL, LESSON_BY_SLUG } from "../data/catalog.js";
import {
  consumeFlashes,
  ensureCsrf,
  flash,
  noStore,
  parsePositiveId,
  parseVideoSource,
  requireCsrf,
  safeCompare,
} from "../lib/security.js";
import { store } from "../lib/store.js";
import {
  canonicalMimeForExt,
  hasValidVideoSignature,
  removeUploadedVideoFile,
  resolveSafeVideoPath,
  videoUploadMiddleware,
} from "../lib/videoUploads.js";

export const videosRouter = express.Router();
export const videoAdminRouter = express.Router();

const PLAYER_JS = `(function () {
  "use strict";
  document.addEventListener("click", function (event) {
    const ytBtn = event.target.closest("button[data-youtube-id]");
    if (ytBtn) {
      const id = ytBtn.dataset.youtubeId || "";
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
      const parent = ytBtn.closest("[data-video-player]");
      if (!parent || parent.dataset.loaded === "yes") return;
      const frame = document.createElement("iframe");
      frame.src = "https://www.youtube-nocookie.com/embed/" + id;
      frame.title = ytBtn.getAttribute("aria-label") || "YouTube tutorial";
      frame.loading = "lazy";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.allow = "encrypted-media; picture-in-picture";
      frame.allowFullscreen = true;
      parent.dataset.loaded = "yes";
      parent.replaceChildren(frame);
      return;
    }

    const vimeoBtn = event.target.closest("button[data-vimeo-id]");
    if (vimeoBtn) {
      const id = vimeoBtn.dataset.vimeoId || "";
      if (!/^\\d{5,12}$/.test(id)) return;
      const parent = vimeoBtn.closest("[data-video-player]");
      if (!parent || parent.dataset.loaded === "yes") return;
      const frame = document.createElement("iframe");
      frame.src = "https://player.vimeo.com/video/" + id + "?dnt=1";
      frame.title = vimeoBtn.getAttribute("aria-label") || "Vimeo tutorial";
      frame.loading = "lazy";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.allow = "fullscreen; picture-in-picture";
      frame.allowFullscreen = true;
      parent.dataset.loaded = "yes";
      parent.replaceChildren(frame);
      return;
    }

    const fileBtn = event.target.closest("button[data-video-file]");
    if (fileBtn) {
      const fileName = fileBtn.dataset.videoFile || "";
      if (!/^[0-9a-f-]{36}\\.(mp4|webm|mov|ogg)$/.test(fileName)) return;
      const parent = fileBtn.closest("[data-video-player]");
      if (!parent || parent.dataset.loaded === "yes") return;
      const video = document.createElement("video");
      video.controls = true;
      video.preload = "metadata";
      video.playsInline = true;
      video.src = "/videos/file/" + encodeURIComponent(fileName);
      video.setAttribute("aria-label", fileBtn.getAttribute("aria-label") || "Uploaded tutorial video");
      parent.dataset.loaded = "yes";
      parent.replaceChildren(video);
      video.focus();
    }
  });
})();`;

export function getVideoLanguages() {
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

function parseEmbedFields(body) {
  const title = String(body.title || "").trim();
  const description = String(body.description || "").trim();
  const link = String(body.youtube_url || body.video_url || "").trim();
  const language = String(body.language || "").trim();
  const lessonSlug = String(body.lesson_slug || "").trim();
  const source = parseVideoSource(link);
  if (
    !source ||
    !title ||
    !language ||
    title.length > 140 ||
    description.length > 1600 ||
    !getVideoLanguages().includes(language) ||
    (lessonSlug && !LESSON_BY_SLUG[lessonSlug])
  ) {
    return null;
  }
  return { ...source, title, description, language, lesson_slug: lessonSlug };
}

videosRouter.get("/", (req, res) => {
  let selectedLevel = String(req.query.level || "").trim();
  if (selectedLevel === "Adult Education") selectedLevel = ADULT_LEVEL;
  const selectedLanguage = String(req.query.language || "").trim();
  const selectedSource = String(req.query.source || "").trim();
  const levels = [...new Set(Object.values(LESSON_BY_SLUG).map((l) => l.level))].sort();
  const languages = getVideoLanguages();
  const allowedSources = ["youtube", "vimeo", "upload"];
  if (
    (selectedLevel && !levels.includes(selectedLevel)) ||
    (selectedLanguage && !languages.includes(selectedLanguage)) ||
    (selectedSource && !allowedSources.includes(selectedSource))
  ) {
    return res.status(400).send("Invalid filter");
  }
  const videos = store.getVideosPublic({
    level: selectedLevel,
    language: selectedLanguage,
    sourceType: selectedSource,
    lessonBySlug: LESSON_BY_SLUG,
  });
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  res.render("videos_public", {
    videos,
    lessons: LESSON_BY_SLUG,
    selectedLevel,
    selectedLanguage,
    selectedSource,
    levels,
    languages,
    signedIn: Boolean(user && user.approved),
  });
});

videosRouter.get("/embed.js", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.type("application/javascript").send(PLAYER_JS);
});

// Safe streaming endpoint for uploaded video files stored outside /public.
videosRouter.get("/file/:filename", (req, res) => {
  const fileName = String(req.params.filename || "").trim();
  const filePath = resolveSafeVideoPath(fileName);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).send("Video file not found");
  }
  // Ensure unpublished uploaded files are only viewable by their owner or an admin.
  const record = [...store.videoTutorials.values()].find((v) => v.file_name === fileName);
  if (!record) return res.status(404).send("Video not found");
  if (record.status !== "published") {
    const user = req.session?.userId ? store.getUser(req.session.userId) : null;
    if (!user || !user.approved || (user.role !== "admin" && record.created_by !== user.id)) {
      return res.status(403).send("This video is not published yet");
    }
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type(record.mime_type || canonicalMimeForExt(path.extname(fileName).toLowerCase()));
  return res.sendFile(filePath);
});

videoAdminRouter.get("/", requireAdmin, noStore, (req, res) => {
  const allVideos = store.getAllVideos();
  const pendingCount = allVideos.filter((v) => v.status === "pending_review").length;
  res.render("videos_admin", {
    videos: allVideos,
    pendingCount,
    lessons: LESSON_BY_SLUG,
    csrf: ensureCsrf(req),
    languages: getVideoLanguages(),
    flashes: consumeFlashes(req),
  });
});

videoAdminRouter.post("/create", requireAdmin, requireCsrf, (req, res) => {
  const fields = parseEmbedFields(req.body);
  if (!fields) {
    return res.status(400).send("Invalid tutorial. Use a YouTube or Vimeo link, approved language, and optional lesson.");
  }
  if (store.findVideoBySource(fields.source_type, fields.video_id)) {
    return res.status(409).send("This video link is already in the library");
  }
  store.createVideo({ ...fields, status: "draft", actorId: req.currentUser.id });
  flash(req, "success", "Video saved as draft. Publish it when ready.");
  res.redirect("/admin/videos/");
});

videoAdminRouter.post("/upload", requireAdmin, (req, res) => {
  videoUploadMiddleware.single("video_file")(req, res, (err) => {
    if (err) {
      flash(req, "danger", err.message || "Video upload failed.");
      return res.redirect("/admin/videos/");
    }
    const file = req.file;
    if (!file) {
      flash(req, "danger", "Please select a video file to upload.");
      return res.redirect("/admin/videos/");
    }
    // Validate CSRF after multer parses multipart body.
    const expected = req.session?.csrfToken || "";
    const supplied = req.get("X-CSRF-Token") || (req.body && req.body.csrf_token) || "";
    if (!expected || !supplied || !safeCompare(supplied, expected)) {
      removeUploadedVideoFile(file.filename);
      return res.status(400).send("Invalid or missing CSRF token");
    }
    const ext = path.extname(file.filename).toLowerCase();
    if (!hasValidVideoSignature(file.path, ext)) {
      removeUploadedVideoFile(file.filename);
      flash(req, "danger", "The uploaded file did not match a valid MP4, WebM, MOV, or OGG video format.");
      return res.redirect("/admin/videos/");
    }
    const title = String(req.body.title || "").trim();
    const description = String(req.body.description || "").trim();
    const language = String(req.body.language || "").trim();
    const lessonSlug = String(req.body.lesson_slug || "").trim();
    if (
      !title ||
      title.length > 140 ||
      description.length > 1600 ||
      !getVideoLanguages().includes(language) ||
      (lessonSlug && !LESSON_BY_SLUG[lessonSlug])
    ) {
      removeUploadedVideoFile(file.filename);
      flash(req, "danger", "Please provide a valid title, language, and optional lesson.");
      return res.redirect("/admin/videos/");
    }
    store.createVideo({
      source_type: "upload",
      video_id: "",
      file_name: file.filename,
      mime_type: canonicalMimeForExt(ext),
      file_size: file.size,
      title,
      description,
      language,
      lesson_slug: lessonSlug,
      status: "draft",
      actorId: req.currentUser.id,
    });
    flash(req, "success", "Uploaded video saved as draft. Publish it when ready.");
    res.redirect("/admin/videos/");
  });
});

videoAdminRouter.post("/:id/edit", requireAdmin, requireCsrf, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).send("Invalid video id");
  const existing = store.getVideoById(id);
  if (!existing) return res.status(404).send("Tutorial not found");

  const title = String(req.body.title || "").trim();
  const description = String(req.body.description || "").trim();
  const language = String(req.body.language || "").trim();
  const lessonSlug = String(req.body.lesson_slug || "").trim();
  if (
    !title ||
    title.length > 140 ||
    description.length > 1600 ||
    !getVideoLanguages().includes(language) ||
    (lessonSlug && !LESSON_BY_SLUG[lessonSlug])
  ) {
    return res.status(400).send("Invalid tutorial details.");
  }

  let updatePayload = { title, description, language, lesson_slug: lessonSlug, status: "draft", actorId: req.currentUser.id };
  if (existing.source_type !== "upload") {
    const source = parseVideoSource(String(req.body.youtube_url || req.body.video_url || "").trim());
    if (!source) return res.status(400).send("Use a valid YouTube or Vimeo link.");
    if (store.findVideoBySource(source.source_type, source.video_id, id)) {
      return res.status(409).send("This video link is already assigned to another tutorial");
    }
    updatePayload = { ...updatePayload, ...source };
  }

  store.updateVideo(id, updatePayload);
  flash(req, "success", "Tutorial updated and returned to draft.");
  res.redirect("/admin/videos/");
});

videoAdminRouter.post("/:id/visibility", requireAdmin, requireCsrf, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).send("Invalid video id");
  const status = String(req.body.status || "");
  if (!["published", "hidden", "pending_review"].includes(status)) return res.status(400).send("Invalid status");
  const updated = store.setVideoStatus(id, status, req.currentUser.id);
  if (!updated) return res.status(404).send("Tutorial not found");
  store.logAdminAction({
    actorId: req.currentUser.id,
    actorName: req.currentUser.username,
    action: "video_status",
    target: `#${id}:${status}`,
  });
  flash(req, "success", `Tutorial is now ${status.replace("_", " ")}.`);
  res.redirect("/admin/videos/");
});

videoAdminRouter.post("/:id/delete", requireAdmin, requireCsrf, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).send("Invalid video id");
  const removed = store.deleteVideo(id);
  if (!removed) return res.status(404).send("Tutorial not found");
  if (removed.file_name) removeUploadedVideoFile(removed.file_name);
  flash(req, "success", "Tutorial deleted.");
  res.redirect("/admin/videos/");
});
