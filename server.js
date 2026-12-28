import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import express from "express";
import session from "express-session";
import { rateLimiter, securityHeaders } from "./lib/security.js";
import { coursesRouter, creatorRouter } from "./routes/creator.js";
import dataStudioRouter from "./routes/dataStudio.js";
import mainRouter from "./routes/main.js";
import stemRouter from "./routes/stem.js";
import studioRouter from "./routes/studio.js";
import { videoAdminRouter, videosRouter } from "./routes/videos.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";

// Use configured SECRET_KEY or generate an ephemeral runtime secret so dev boots cleanly.
const SESSION_SECRET = process.env.SECRET_KEY || crypto.randomBytes(32).toString("hex");
if (!process.env.SECRET_KEY) {
  console.warn("[TechDialect] SECRET_KEY not set — using an ephemeral session secret for this run.");
}

const app = express();
app.disable("x-powered-by");
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.set("trust proxy", 1);

app.use(securityHeaders);
app.use(express.urlencoded({ extended: true, limit: "3mb" }));
app.use(express.json({ limit: "3mb" }));
app.use(
  session({
    name: "techdialect.sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: process.env.COOKIE_SECURE === "1" ? "none" : "lax",
      secure: process.env.COOKIE_SECURE === "1",
      maxAge: 2 * 60 * 60 * 1000,
    },
  })
);
app.use((req, _res, next) => {
  const isHttps = req.secure || req.get("x-forwarded-proto") === "https";
  if (req.session?.cookie && isHttps) {
    req.session.cookie.secure = true;
    req.session.cookie.sameSite = "none";
  }
  next();
});
app.use(rateLimiter(SESSION_SECRET));
app.use(express.static(path.join(__dirname, "public")));

// Mount routes matching the original Flask blueprints and app routes.
app.use("/learn", stemRouter);
app.use("/videos", videosRouter);
app.use("/admin/videos", videoAdminRouter);
app.use("/creator", creatorRouter);
app.use("/courses", coursesRouter);
app.use("/data", dataStudioRouter);
app.use("/studio", studioRouter);
app.use("/", mainRouter);

app.use((_req, res) => {
  res.status(404).send("Not found");
});

app.use((err, _req, res, _next) => {
  console.error("[TechDialect] Request error:", err.message);
  if (res.headersSent) return;
  res.status(err.status || 500).send("Internal server error");
});

export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, HOST, () => {
    console.log("=================================================================");
    console.log("  TECHDIALECT  v7.0  (Node.js / Express + EJS)");
    console.log(`  URL    : http://${HOST}:${PORT}`);
    console.log(`  AI     : ${process.env.HF_TOKEN ? "HuggingFace API active" : "DB-only mode (set HF_TOKEN to enable AI)"}`);
    console.log("  Store  : In-memory (data resets on container restart)");
    console.log("=================================================================");
  });
}

