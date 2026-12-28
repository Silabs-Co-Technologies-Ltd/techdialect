/**
 * Enhanced 3-tier translation engine:
 * 1. Exact & normalized/stemmed match against verified store entries
 * 2. Multi-signal fuzzy matching (Damerau-Levenshtein, Jaro-Winkler,
 *    token-sorted similarity, stopword-aware stem overlap, trigram Dice)
 *    plus longest-match verified glossary extraction for multi-word phrases
 * 3. HuggingFace NLLB-200 Inference API with proper src_lang / tgt_lang
 *    parameters (no instruction prompt pollution) and verified output checks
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

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from",
  "has", "have", "in", "is", "it", "of", "on", "or", "that", "the",
  "this", "to", "was", "were", "will", "with",
]);

export function isAiActive() {
  return Boolean(process.env.HF_TOKEN);
}

// Lightweight English stemmer for better matching of plurals & inflections.
export function stemToken(word) {
  let w = String(word || "").toLowerCase().trim();
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("sses") || w.endsWith("shes") || w.endsWith("ches") || w.endsWith("xes") || w.endsWith("zes")) {
    return w.slice(0, -2);
  }
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) {
    w = w.slice(0, -1);
  }
  if (w.endsWith("ing") && w.length > 5) {
    let base = w.slice(0, -3);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (w.endsWith("ed") && w.length > 4) {
    let base = w.slice(0, -2);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (w.endsWith("ment") && w.length > 6) return w.slice(0, -4);
  if (w.endsWith("tion") && w.length > 6) return w.slice(0, -3) + "t";
  if (w.endsWith("er") && w.length > 5) return w.slice(0, -2);
  return w;
}

function tokenize(normText, dropStopWords = false) {
  const tokens = String(normText || "").split(" ").filter(Boolean);
  if (!dropStopWords) return tokens;
  const filtered = tokens.filter((t) => !STOP_WORDS.has(t));
  return filtered.length ? filtered : tokens;
}

function toStems(tokens) {
  return tokens.map(stemToken);
}

// Optimal String Alignment (Damerau-Levenshtein) treats adjacent transpositions as 1 edit.
function damerauLevenshteinRatio(a, b) {
  if (a === b) return 1.0;
  if (!a.length || !b.length) return 0.0;
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return Math.max(0, 1 - dp[m][n] / Math.max(m, n));
}

// Jaro-Winkler similarity gives strong precision on single-word typos & prefix matches.
function jaroWinkler(a, b) {
  if (a === b) return 1.0;
  if (!a.length || !b.length) return 0.0;
  const matchDistance = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array(a.length).fill(false);
  const bMatches = new Array(b.length).fill(false);
  let matches = 0;

  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j] || a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0.0;

  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro =
    (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  const maxPrefix = Math.min(4, a.length, b.length);
  for (let i = 0; i < maxPrefix; i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

// Character trigram Dice coefficient handles morphological variations & longer strings.
function trigramDice(a, b) {
  if (a === b) return 1.0;
  if (a.length < 2 || b.length < 2) return 0.0;
  const makeGrams = (str) => {
    const padded = ` ${str} `;
    const grams = new Map();
    for (let i = 0; i <= padded.length - 3; i++) {
      const g = padded.slice(i, i + 3);
      grams.set(g, (grams.get(g) || 0) + 1);
    }
    return grams;
  };
  const ga = makeGrams(a);
  const gb = makeGrams(b);
  let overlap = 0;
  let totalA = 0;
  let totalB = 0;
  for (const [g, count] of ga) {
    totalA += count;
    if (gb.has(g)) overlap += Math.min(count, gb.get(g));
  }
  for (const count of gb.values()) totalB += count;
  return totalA + totalB > 0 ? (2 * overlap) / (totalA + totalB) : 0;
}

function jaccardSimilarity(tokensA, tokensB) {
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  if (!setA.size || !setB.size) return 0;
  let intersect = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersect++;
  }
  const union = setA.size + setB.size - intersect;
  return union > 0 ? intersect / union : 0;
}

function computeCandidateScore(qNorm, tNorm) {
  const dlScore = damerauLevenshteinRatio(qNorm, tNorm);
  const jwScore = jaroWinkler(qNorm, tNorm);
  const triScore = trigramDice(qNorm, tNorm);

  const qRawTokens = tokenize(qNorm, false);
  const tRawTokens = tokenize(tNorm, false);
  const qContent = tokenize(qNorm, true);
  const tContent = tokenize(tNorm, true);

  const qStems = toStems(qContent);
  const tStems = toStems(tContent);
  const rawJaccard = jaccardSimilarity(qRawTokens, tRawTokens);
  const stemJaccard = jaccardSimilarity(qStems, tStems);

  // Token-sorted string handles word-order variations ("cycle of water" vs "water cycle").
  const qSorted = [...qContent].sort().join(" ");
  const tSorted = [...tContent].sort().join(" ");
  const sortedRatio = qSorted && tSorted ? damerauLevenshteinRatio(qSorted, tSorted) : dlScore;

  // Mild length-ratio penalty prevents a 1-word query from over-matching long sentences.
  const lenRatio = Math.min(qNorm.length, tNorm.length) / Math.max(qNorm.length, tNorm.length, 1);
  const lengthFactor = qNorm.length <= 5 ? 0.72 + 0.28 * lenRatio : 0.8 + 0.2 * lenRatio;

  const isSingleWord = qRawTokens.length === 1 && tRawTokens.length === 1;
  let rawScore;
  let matchType = "fuzzy";

  if (qStems.length === tStems.length && qStems.join(" ") === tStems.join(" ") && qStems.length > 0) {
    rawScore = 0.96;
    matchType = "stem";
  } else if (isSingleWord) {
    rawScore = Math.max(dlScore, 0.52 * dlScore + 0.28 * jwScore + 0.2 * triScore);
    matchType = dlScore >= 0.75 ? "typo" : "fuzzy";
  } else {
    const lexicalScore = 0.55 * stemJaccard + 0.45 * rawJaccard;
    rawScore = Math.max(
      dlScore,
      0.34 * sortedRatio + 0.34 * lexicalScore + 0.2 * triScore + 0.12 * dlScore
    );
    matchType = stemJaccard >= 0.75 ? "phrase" : "fuzzy";
  }

  return {
    score: Math.min(0.99, Math.max(0, rawScore * (matchType === "stem" ? 1 : lengthFactor))),
    matchType,
  };
}

function confidenceLabel(score) {
  if (score >= 0.9) return "high";
  if (score >= 0.7) return "medium";
  return "low";
}

// Find verified vocabulary entries appearing inside a longer English phrase (longest match first).
export function extractGlossaryMatches(english, lang, maxMatches = 6) {
  const qNorm = normalizeEnglishText(english);
  const qTokens = tokenize(qNorm, false);
  if (qTokens.length < 2) return [];

  const verified = store.getVerifiedByLang(lang);
  if (!verified.length) return [];

  // Map normalized term -> entry for fast phrase lookup.
  const byNorm = new Map();
  for (const row of verified) {
    if (row.english_norm && row.english_norm !== qNorm && row.english_norm.length >= 2) {
      byNorm.set(row.english_norm, row);
    }
  }

  const matched = [];
  const used = new Array(qTokens.length).fill(false);
  const maxN = Math.min(5, qTokens.length);

  for (let n = maxN; n >= 1; n--) {
    for (let i = 0; i <= qTokens.length - n; i++) {
      let overlaps = false;
      for (let k = i; k < i + n; k++) {
        if (used[k]) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      const slice = qTokens.slice(i, i + n).join(" ");
      if (n === 1 && STOP_WORDS.has(slice)) continue;
      const hit = byNorm.get(slice);
      if (hit) {
        for (let k = i; k < i + n; k++) used[k] = true;
        matched.push({
          english: hit.english_text,
          local: hit.local_text,
          category: hit.category,
        });
        if (matched.length >= maxMatches) return matched;
      }
    }
  }
  return matched;
}

export function findFuzzy(english, lang) {
  const qNorm = normalizeEnglishText(english);
  if (qNorm.length < MIN_FUZZY_QUERY_LEN) {
    return { bestRow: null, score: 0, matchType: "fuzzy", suggestions: [] };
  }
  const rows = store.getFuzzyCandidates(qNorm, lang);
  if (!rows.length) {
    return { bestRow: null, score: 0, matchType: "fuzzy", suggestions: [] };
  }

  const scored = [];
  for (const row of rows) {
    const tNorm = row.english_norm || normalizeEnglishText(row.english_text);
    if (!tNorm) continue;
    const { score, matchType } = computeCandidateScore(qNorm, tNorm);
    scored.push({ row, score, matchType });
  }

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0] || null;
  const threshold = qNorm.length <= 5 ? SHORT_QUERY_THRESHOLD : SIMILARITY_THRESHOLD;
  const suggestions = scored
    .filter((s) => s.score >= Math.max(0.38, threshold - 0.16))
    .slice(0, 3)
    .map(({ row, score, matchType }) => ({
      english: row.english_text,
      local: row.local_text,
      category: row.category,
      score,
      confidence: confidenceLabel(score),
      match_type: matchType,
    }));

  if (best && best.score >= threshold) {
    return {
      bestRow: best.row,
      score: best.score,
      matchType: best.matchType,
      suggestions,
    };
  }
  return { bestRow: null, score: best ? best.score : 0, matchType: "fuzzy", suggestions };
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
    const item = data[0];
    return String(item?.translation_text || item?.generated_text || "").trim() || null;
  }
  if (data && typeof data === "object") {
    return String(data.translation_text || data.generated_text || "").trim() || null;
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

  // NLLB-200 is a direct Seq2Seq translation model: send clean source text with src_lang/tgt_lang.
  const payload = {
    inputs: safe,
    parameters: {
      src_lang: "eng_Latn",
      tgt_lang: nllbCode,
      max_length: 256,
    },
    options: {
      wait_for_model: true,
    },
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

  // Tier 1: Exact verified match (case/diacritic/contraction normalized)
  const exact = store.findExact(cleaned, lang);
  if (exact) {
    return {
      status: "exact",
      source: "Verified database (exact match)",
      match_type: "exact",
      confidence: "high",
      score: 1,
      english: exact.english_text,
      local: exact.local_text,
      lang,
      category: exact.category,
      saved: true,
      matched_terms: [],
      suggestions: [],
    };
  }

  // Tier 2: Multi-signal fuzzy + morphological stem + token-order matching
  const { bestRow, score, matchType, suggestions } = findFuzzy(cleaned, lang);
  const matchedTerms = extractGlossaryMatches(cleaned, lang);
  if (bestRow && (matchType === "stem" || score >= 0.88)) {
    const label =
      matchType === "stem" ? "stem match" : `${Math.round(score * 100)}% similar`;
    return {
      status: "fuzzy",
      source: `Verified database (${label})`,
      match_type: matchType,
      confidence: confidenceLabel(score),
      score,
      english: bestRow.english_text,
      local: bestRow.local_text,
      lang,
      category: bestRow.category,
      saved: true,
      original_query: cleaned,
      matched_terms: matchedTerms,
      suggestions,
    };
  }

  if (bestRow) {
    const typeLabel =
      matchType === "typo"
        ? "spelling match"
        : matchType === "phrase"
        ? "phrase match"
        : "similar term";
    return {
      status: "fuzzy",
      source: `Verified database (${typeLabel} · ${Math.round(score * 100)}%)`,
      match_type: matchType,
      confidence: confidenceLabel(score),
      score,
      english: bestRow.english_text,
      local: bestRow.local_text,
      lang,
      category: bestRow.category,
      saved: true,
      original_query: cleaned,
      matched_terms: matchedTerms,
      suggestions,
    };
  }

  // Tier 3: NLLB-200 machine translation (when HF_TOKEN is configured)
  const ai = await callHfApiDetailed(cleaned, lang);
  if (ai.translation) {
    return {
      status: "ai",
      source: `NLLB-200 AI draft (→ ${lang})`,
      match_type: "ai",
      confidence: "medium",
      english: cleaned,
      local: ai.translation,
      lang,
      category: "General",
      saved: false,
      matched_terms: matchedTerms,
      suggestions,
    };
  }

  const hint = process.env.HF_TOKEN ? "" : " (set HF_TOKEN to enable NLLB-200 AI drafts)";
  return {
    status: "not_found",
    source: "Not found",
    match_type: "none",
    confidence: "low",
    english: cleaned,
    local: "",
    lang,
    saved: false,
    matched_terms: matchedTerms,
    suggestions,
    message: matchedTerms.length
      ? `No full ${lang} match found yet${hint}. Verified terms found inside your text are shown below.`
      : `No ${lang} translation found${hint}. Add it in Quick Entry below.`,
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
