/**
 * 3-tier translation engine ported from smart_translation_system.py:
 * 1. Exact verified match in store
 * 2. Fuzzy similarity match (sequence similarity + token Jaccard)
 * 3. HuggingFace NLLB-200 Inference API (optional, when HF_TOKEN is set)
 */
import {
  MAX_CHUNK_CHARS,
  MAX_INPUT_CHARS,
  MIN_FUZZY_QUERY_LEN,
  SHORT_QUERY_THRESHOLD,
  SIMILARITY_THRESHOLD,
  normalizeEnglishText,
} from "../data/catalog.js";
import { store } from "./store.js";

const HF_MODEL_URL =
  "https://api-inference.huggingface.co/models/facebook/nllb-200-distilled-600M";
const HF_MAX_RETRIES = 2;

export function isAiActive() {
  return Boolean(process.env.HF_TOKEN);
}

// Levenshtein-based similarity ratio (approximates difflib.SequenceMatcher.ratio)
function sequenceRatio(a, b) {
  if (a === b) return 1.0;
  if (!a.length || !b.length) return 0.0;
  const maxLen = a.length + b.length;
  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  const distance = prev[b.length];
  return Math.max(0, 1 - distance / Math.max(a.length, b.length, maxLen / 2));
}

export function findFuzzy(english, lang) {
  const qNorm = normalizeEnglishText(english);
  if (qNorm.length < MIN_FUZZY_QUERY_LEN) {
    return { bestRow: null, score: 0, suggestions: [] };
  }
  const rows = store.getFuzzyCandidates(qNorm, lang);
  if (!rows.length) return { bestRow: null, score: 0, suggestions: [] };

  const qTokens = new Set(qNorm.split(" ").filter(Boolean));
  const scored = [];
  let bestRow = null;
  let bestScore = 0;

  for (const row of rows) {
    const tNorm = normalizeEnglishText(row.english_text);
    const seqScore = sequenceRatio(qNorm, tNorm);
    const tTokens = new Set(tNorm.split(" ").filter(Boolean));
    let union = new Set([...qTokens, ...tTokens]).size;
    let intersect = 0;
    for (const tok of qTokens) {
      if (tTokens.has(tok)) intersect++;
    }
    const tokenScore = union > 0 ? intersect / union : 0;
    const score = Math.max(seqScore, 0.65 * seqScore + 0.35 * tokenScore);
    scored.push({ row, score });
    if (score > bestScore) {
      bestScore = score;
      bestRow = row;
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const threshold = qNorm.length <= 5 ? SHORT_QUERY_THRESHOLD : SIMILARITY_THRESHOLD;
  const suggestions = scored.slice(0, 3).map(({ row, score }) => ({
    english: row.english_text,
    local: row.local_text,
    category: row.category,
    score,
  }));

  return bestScore >= threshold
    ? { bestRow, score: bestScore, suggestions }
    : { bestRow: null, score: bestScore, suggestions };
}

function shorten(text, maxWidth) {
  const s = String(text || "").trim();
  if (s.length <= maxWidth) return s;
  const cut = s.slice(0, maxWidth - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > maxWidth / 2 ? cut.slice(0, lastSpace) : cut).trim() + "…";
}

function parseHfText(data) {
  if (Array.isArray(data) && data.length > 0) {
    return (data[0]?.generated_text || "").trim() || null;
  }
  if (data && typeof data === "object") {
    return (data.generated_text || "").trim() || null;
  }
  return null;
}

export async function callHfApiDetailed(english, lang) {
  const token = process.env.HF_TOKEN;
  if (!token) return { ok: false, error: "hf_unavailable", translation: null };
  const nllbCode = store.getNllbCode(lang);
  if (!nllbCode) return { ok: false, error: "nllb_code_missing", translation: null };
  const safe = shorten(english, MAX_INPUT_CHARS);
  if (!safe) return { ok: false, error: "empty_input", translation: null };

  const examples = store.getTranslations({ lang, limit: 5 });
  const exBlock = examples
    .map((e) => `English: ${e.english_text}\n${lang}: ${e.local_text}\n\n`)
    .join("");
  const prompt =
    `Translate the following English text to ${lang} (${nllbCode}).\n` +
    "Return only the translated text. Do not add labels, notes, or explanations.\n\n" +
    `${exBlock}English: ${safe}`;

  const payload = {
    inputs: prompt,
    parameters: { max_new_tokens: 150, temperature: 0.2, do_sample: false },
  };

  for (let attempt = 0; attempt <= HF_MAX_RETRIES; attempt++) {
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      const res = await fetch(HF_MODEL_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - start;
      if ([429, 500, 502, 503, 504].includes(res.status) && attempt < HF_MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const translation = parseHfText(data);
      if (translation) {
        return { ok: true, error: null, translation, latency_ms: latencyMs };
      }
      return { ok: false, error: "empty_model_output", translation: null, latency_ms: latencyMs };
    } catch {
      if (attempt < HF_MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return { ok: false, error: "request_failed", translation: null };
    }
  }
  return { ok: false, error: "request_failed", translation: null };
}

export async function translateText(english, lang) {
  const cleaned = String(english || "").trim();
  if (!cleaned) return { status: "error", message: "Please enter some text." };
  if (!store.getLangNames().has(lang)) {
    return { status: "error", message: `Unknown language: ${lang}` };
  }
  const exact = store.findExact(cleaned, lang);
  if (exact) {
    return {
      status: "exact",
      source: "Database (exact match)",
      english: exact.english_text,
      local: exact.local_text,
      lang,
      category: exact.category,
      saved: true,
    };
  }
  const { bestRow, score, suggestions } = findFuzzy(cleaned, lang);
  if (bestRow) {
    return {
      status: "fuzzy",
      source: `Database (fuzzy — ${Math.round(score * 100)}% similar)`,
      english: bestRow.english_text,
      local: bestRow.local_text,
      lang,
      category: bestRow.category,
      score,
      saved: true,
      original_query: cleaned,
      suggestions,
    };
  }
  const ai = await callHfApiDetailed(cleaned, lang);
  if (ai.translation) {
    return {
      status: "ai",
      source: `AI (HuggingFace → ${lang})`,
      english: cleaned,
      local: ai.translation,
      lang,
      category: "General",
      saved: false,
    };
  }
  const hint = process.env.HF_TOKEN ? "" : " (set HF_TOKEN to enable AI)";
  return {
    status: "not_found",
    source: "Not found",
    english: cleaned,
    local: "",
    lang,
    saved: false,
    message: `No ${lang} translation found${hint}. Add it manually below.`,
  };
}

export function splitChunks(text) {
  const paragraphs = String(text || "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks = [];
  for (const para of paragraphs) {
    if (para.length <= MAX_CHUNK_CHARS) {
      chunks.push(para);
      continue;
    }
    const sentences = para.split(/(?<=[.!?])\s+/);
    let current = "";
    for (const raw of sentences) {
      const sent = raw.trim();
      if (!sent) continue;
      if (current.length + sent.length + 1 <= MAX_CHUNK_CHARS) {
        current = (current + " " + sent).trim();
      } else {
        if (current) chunks.push(current);
        current = sent.length > MAX_CHUNK_CHARS ? shorten(sent, MAX_CHUNK_CHARS) : sent;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks.filter((c) => c.trim());
}

export async function translateArticle(text, lang) {
  const cleaned = String(text || "").trim();
  if (!cleaned) return { status: "error", message: "No text provided." };
  if (!store.getLangNames().has(lang)) {
    return { status: "error", message: `Unknown language: ${lang}` };
  }
  if (!process.env.HF_TOKEN) {
    return { status: "no_ai", message: "HF_TOKEN not set. Article translation requires AI." };
  }
  const chunks = splitChunks(cleaned);
  const results = [];
  const parts = [];
  let successCount = 0;
  let failCount = 0;
  let totalLatency = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const exact = store.findExact(chunk, lang);
    let local = "";
    let src = "db";
    let chunkStatus = "from_db";
    if (exact) {
      local = exact.local_text;
      successCount++;
    } else {
      src = "ai";
      const ai = await callHfApiDetailed(chunk, lang);
      local = ai.translation || "";
      chunkStatus = local ? "translated" : `failed_${ai.error || "unknown"}`;
      if (local) {
        successCount++;
        totalLatency += Number(ai.latency_ms || 0);
      } else {
        failCount++;
      }
    }
    results.push({ index: i, english: chunk, local, source: src, status: chunkStatus });
    parts.push(local || "[translation unavailable]");
  }
  const avgLatency = successCount ? Math.floor(totalLatency / successCount) : 0;
  return {
    status: "ok",
    lang,
    chunks: results,
    total_chunks: results.length,
    success_count: successCount,
    fail_count: failCount,
    avg_latency_ms: avgLatency,
    full_translation: parts.join("\n\n"),
  };
}
