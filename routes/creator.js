import path from "node:path";
import express from "express";
import { CATEGORIES, LESSON_BY_SLUG } from "../data/catalog.js";
import {
  consumeFlashes,
  ensureCsrf,
  flash,
  noStore,
  parsePositiveId,
  parseVideoSource,
  requireCsrf,
  safeCompare,
  validateEnrollmentUrl,
} from "../lib/security.js";
import { store } from "../lib/store.js";
import {
  canonicalMimeForExt,
  hasValidVideoSignature,
  removeUploadedVideoFile,
  videoUploadMiddleware,
} from "../lib/videoUploads.js";
import { getVideoLanguages } from "./videos.js";

export const creatorRouter = express.Router();
export const coursesRouter = express.Router();

function requireCreator(req, res, next) {
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  if (!user || !user.approved) {
    if (req.method === "GET") {
      flash(req, "info", "Sign in with an approved account to add tutorials and create courses.");
      return res.redirect("/login");
    }
    return res.status(403).send("Approved account required");
  }
  req.currentUser = user;
  next();
}

function requirePremiumUnlocked(req, res, next) {
  const eligibility = store.getCreatorEligibility(req.currentUser);
  if (!eligibility.unlocked) {
    return res
      .status(403)
      .send(
        `Publish ${eligibility.remaining} more tutorial${eligibility.remaining === 1 ? "" : "s"} to unlock Premium Courses (${eligibility.publishedCount}/${eligibility.target}).`
      );
  }
  req.eligibility = eligibility;
  next();
}

function hasValidCsrfToken(req) {
  const expected = req.session?.csrfToken || "";
  const supplied = req.get("X-CSRF-Token") || (req.body && req.body.csrf_token) || "";
  return safeCompare(supplied, expected);
}

// ── Creator Studio: Add Tutorials (Embed YouTube/Vimeo or Upload MP4/WebM) ───
creatorRouter.get("/", requireCreator, noStore, (req, res) => {
  const eligibility = store.getCreatorEligibility(req.currentUser);
  const myVideos = store.getVideosByUser(req.currentUser.id);
  const myCourses = store.getCoursesByUser(req.currentUser.id);
  res.render("creator_studio", {
    user: req.currentUser,
    eligibility,
    myVideos,
    myCourses,
    lessons: LESSON_BY_SLUG,
    languages: getVideoLanguages(),
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
  });
});

creatorRouter.post("/videos/embed", requireCreator, requireCsrf, (req, res) => {
  const title = String(req.body.title || "").trim();
  const description = String(req.body.description || "").trim();
  const videoUrl = String(req.body.video_url || "").trim();
  const language = String(req.body.language || "").trim();
  const lessonSlug = String(req.body.lesson_slug || "").trim();
  const source = parseVideoSource(videoUrl);

  if (!source) {
    flash(req, "danger", "Please paste a valid HTTPS YouTube or Vimeo link.");
    return res.redirect("/creator/");
  }
  if (
    !title ||
    title.length > 140 ||
    description.length > 1600 ||
    !getVideoLanguages().includes(language) ||
    (lessonSlug && !LESSON_BY_SLUG[lessonSlug])
  ) {
    flash(req, "danger", "Please fill in a valid title (max 140 chars), approved language, and optional lesson.");
    return res.redirect("/creator/");
  }
  if (store.findVideoBySource(source.source_type, source.video_id)) {
    flash(req, "warning", "That video link has already been submitted to TechDialect.");
    return res.redirect("/creator/");
  }

  const initialStatus = req.currentUser.role === "admin" ? "published" : "pending_review";
  store.createVideo({
    ...source,
    title,
    description,
    language,
    lesson_slug: lessonSlug,
    status: initialStatus,
    actorId: req.currentUser.id,
  });

  flash(
    req,
    "success",
    initialStatus === "published"
      ? "Tutorial published to the video library!"
      : "Tutorial submitted for review. It will count toward your Premium Courses target once published."
  );
  res.redirect("/creator/");
});

creatorRouter.post("/videos/upload", requireCreator, (req, res) => {
  videoUploadMiddleware.single("video_file")(req, res, (err) => {
    if (err) {
      flash(req, "danger", err.message || "Video upload failed. Max file size is 50 MB.");
      return res.redirect("/creator/");
    }
    const file = req.file;
    if (!file) {
      flash(req, "danger", "Please choose an MP4, WebM, MOV, or OGG file to upload.");
      return res.redirect("/creator/");
    }
    if (!hasValidCsrfToken(req)) {
      removeUploadedVideoFile(file.filename);
      return res.status(400).send("Invalid or missing CSRF token");
    }
    const ext = path.extname(file.filename).toLowerCase();
    if (!hasValidVideoSignature(file.path, ext)) {
      removeUploadedVideoFile(file.filename);
      flash(req, "danger", "File contents did not match a supported video format (MP4, WebM, MOV, OGG).");
      return res.redirect("/creator/");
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
      flash(req, "danger", "Please provide a valid title, approved language, and optional lesson.");
      return res.redirect("/creator/");
    }

    const initialStatus = req.currentUser.role === "admin" ? "published" : "pending_review";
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
      status: initialStatus,
      actorId: req.currentUser.id,
    });

    flash(
      req,
      "success",
      initialStatus === "published"
        ? "Uploaded tutorial published to the video library!"
        : "Video uploaded and submitted for review. It will appear publicly once approved."
    );
    res.redirect("/creator/");
  });
});

creatorRouter.post("/videos/:id/delete", requireCreator, requireCsrf, (req, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).send("Invalid video id");
  const existing = store.getVideoById(id);
  if (!existing) return res.status(404).send("Tutorial not found");
  if (existing.created_by !== req.currentUser.id && req.currentUser.role !== "admin") {
    return res.status(403).send("You can only delete your own tutorials.");
  }
  const removed = store.deleteVideo(id);
  if (removed?.file_name) removeUploadedVideoFile(removed.file_name);
  flash(req, "success", "Tutorial removed.");
  res.redirect("/creator/");
});

// ── Creator Studio: Premium Courses (Unlocked after reaching video target) ───
creatorRouter.get("/courses", requireCreator, noStore, (req, res) => {
  const eligibility = store.getCreatorEligibility(req.currentUser);
  const myCourses = store.getCoursesByUser(req.currentUser.id);
  const myPublishedVideos = store
    .getVideosByUser(req.currentUser.id)
    .filter((v) => v.status === "published" || req.currentUser.role === "admin");
  res.render("creator_courses", {
    user: req.currentUser,
    eligibility,
    myCourses,
    myPublishedVideos,
    languages: getVideoLanguages(),
    categories: CATEGORIES,
    csrf: ensureCsrf(req),
    flashes: consumeFlashes(req),
  });
});

creatorRouter.post("/courses/create", requireCreator, requirePremiumUnlocked, requireCsrf, (req, res) => {
  const title = String(req.body.title || "").trim();
  const summary = String(req.body.summary || "").trim();
  const language = String(req.body.language || "").trim();
  const category = String(req.body.category || "General").trim();
  const priceRaw = String(req.body.price_ngn || "0").trim();
  const priceNgn = Number(priceRaw);
  const enrollUrl = validateEnrollmentUrl(req.body.enroll_url || "");

  if (
    !title ||
    title.length > 120 ||
    !summary ||
    summary.length > 1500 ||
    !getVideoLanguages().includes(language) ||
    !CATEGORIES.includes(category) ||
    !Number.isFinite(priceNgn) ||
    priceNgn < 0 ||
    priceNgn > 10000000 ||
    enrollUrl === null
  ) {
    flash(req, "danger", "Please check course title, summary, language, price, and HTTPS enrollment URL.");
    return res.redirect("/creator/courses");
  }

  store.createCourse({
    title,
    summary,
    language,
    category,
    price_ngn: priceNgn,
    enroll_url: enrollUrl,
    creatorId: req.currentUser.id,
  });
  flash(req, "success", "Course draft created. Add modules below, then publish when ready.");
  res.redirect("/creator/courses");
});

creatorRouter.post("/courses/:id/modules/add", requireCreator, requirePremiumUnlocked, requireCsrf, (req, res) => {
  const courseId = parsePositiveId(req.params.id);
  if (!courseId) return res.status(400).send("Invalid course id");
  const course = store.getCourseById(courseId);
  if (!course) return res.status(404).send("Course not found");
  if (course.creator_id !== req.currentUser.id && req.currentUser.role !== "admin") {
    return res.status(403).send("You can only modify your own courses.");
  }

  const title = String(req.body.title || "").trim();
  const description = String(req.body.description || "").trim();
  const videoIdRaw = String(req.body.video_tutorial_id || "").trim();
  const isPreview = req.body.is_preview === "1" || req.body.is_preview === "on";
  let videoId = null;

  if (videoIdRaw) {
    videoId = parsePositiveId(videoIdRaw);
    const vid = videoId ? store.getVideoById(videoId) : null;
    if (!vid || (vid.created_by !== req.currentUser.id && req.currentUser.role !== "admin")) {
      flash(req, "danger", "Please choose one of your own uploaded or embedded tutorials.");
      return res.redirect("/creator/courses");
    }
  }
  if (!title || title.length > 140 || description.length > 1000) {
    flash(req, "danger", "Please provide a valid module title (max 140 chars).");
    return res.redirect("/creator/courses");
  }

  store.addCourseModule({
    courseId,
    title,
    description,
    videoTutorialId: videoId,
    isPreview,
  });
  flash(req, "success", "Module added to course.");
  res.redirect("/creator/courses");
});

creatorRouter.post("/courses/:id/modules/:modId/delete", requireCreator, requirePremiumUnlocked, requireCsrf, (req, res) => {
  const courseId = parsePositiveId(req.params.id);
  const modId = parsePositiveId(req.params.modId);
  if (!courseId || !modId) return res.status(400).send("Invalid id");
  const course = store.getCourseById(courseId);
  if (!course) return res.status(404).send("Course not found");
  if (course.creator_id !== req.currentUser.id && req.currentUser.role !== "admin") {
    return res.status(403).send("You can only modify your own courses.");
  }
  store.deleteCourseModule(courseId, modId);
  flash(req, "success", "Module removed.");
  res.redirect("/creator/courses");
});

creatorRouter.post("/courses/:id/visibility", requireCreator, requirePremiumUnlocked, requireCsrf, (req, res) => {
  const courseId = parsePositiveId(req.params.id);
  if (!courseId) return res.status(400).send("Invalid course id");
  const course = store.getCourseById(courseId);
  if (!course) return res.status(404).send("Course not found");
  if (course.creator_id !== req.currentUser.id && req.currentUser.role !== "admin") {
    return res.status(403).send("You can only modify your own courses.");
  }
  const status = String(req.body.status || "");
  if (!["published", "draft"].includes(status)) return res.status(400).send("Invalid status");
  if (status === "published" && course.module_count === 0) {
    flash(req, "warning", "Add at least one module before publishing your course.");
    return res.redirect("/creator/courses");
  }
  store.setCourseStatus(courseId, status);
  flash(req, "success", status === "published" ? "Course published to the catalog!" : "Course moved back to draft.");
  res.redirect("/creator/courses");
});

// ── Public Courses Catalog & Detail ──────────────────────────────────────────
coursesRouter.get("/", (req, res) => {
  const selectedLanguage = String(req.query.language || "").trim();
  const selectedPricing = String(req.query.pricing || "").trim();
  const languages = getVideoLanguages();
  if (
    (selectedLanguage && !languages.includes(selectedLanguage)) ||
    (selectedPricing && !["free", "premium"].includes(selectedPricing))
  ) {
    return res.status(400).send("Invalid filter");
  }
  const courses = store.getPublicCourses({
    language: selectedLanguage,
    pricing: selectedPricing,
  });
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  res.render("courses_public", {
    courses,
    languages,
    selectedLanguage,
    selectedPricing,
    target: store.getCreatorEligibility(user).target,
    signedIn: Boolean(user && user.approved),
  });
});

coursesRouter.get("/:slug", (req, res) => {
  const course = store.getCourseBySlug(String(req.params.slug || "").trim());
  const user = req.session?.userId ? store.getUser(req.session.userId) : null;
  const isOwnerOrAdmin = Boolean(
    user && user.approved && course && (user.role === "admin" || course.creator_id === user.id)
  );
  if (!course || (course.status !== "published" && !isOwnerOrAdmin)) {
    return res.status(404).send("Course not found");
  }
  res.render("course_detail", {
    course,
    isOwnerOrAdmin,
  });
});
