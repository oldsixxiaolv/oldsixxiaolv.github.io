#!/usr/bin/env node
/**
 * 论文精读交互门禁（纯站点核心检查：PI2 + PI8 + PI9）
 *
 *   PI2 批注 kind 集合与 CSS 调色板闭环：
 *       annotations.js 的 KIND_LABELS 与 KIND_ICONS 键集合一致；
 *       样式表里定义的 --kind-<kind>-edge 与 --kind-<kind>-ink 成对齐全。
 *   PI8 论文正文小节标题必须带显式 id（匹配 toc.js 的 HEADING_SELECTOR）。
 *   PI9 同一份论文正文里的 id 不得重复。
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(process.env.PI_ROOT || path.join(__dirname, ".."));
const CSS_DIR_REL = "src/assets/css";
const JS_REL = "src/assets/js/paper-reader/annotations.js";
const TOC_JS_REL = "src/assets/js/paper-reader/toc.js";
const PAPERS_DIR_REL = "src/content/papers";

const problems = [];
const fail = (m) => problems.push(m);

function readText(rel) {
  try {
    return fs.readFileSync(path.join(ROOT, rel), "utf8");
  } catch {
    return null;
  }
}

function walkFiles(rel, ext) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith("._")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(ext)) out.push(p);
    }
  };
  walk(path.join(ROOT, rel));
  return out;
}

function extractObjKeys(text, constName) {
  if (!text) return [];
  const m = text.match(new RegExp(`const\\s+${constName}\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`));
  if (!m) return [];
  const out = [];
  for (const line of m[1].split("\n")) {
    const km = line.match(/^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*:/);
    if (km) out.push(km[1]);
  }
  return out;
}

/* ---------------- PI2: kind 集合与 --kind-* 调色板闭环 ---------------- */
const jsText = readText(JS_REL);
if (!jsText) {
  fail(`PI2 找不到批注脚本真源：${JS_REL}`);
} else {
  const labels = extractObjKeys(jsText, "KIND_LABELS");
  const icons = extractObjKeys(jsText, "KIND_ICONS");
  if (!labels.length || !icons.length) {
    fail(`PI2 无法从 ${JS_REL} 解析 KIND_LABELS / KIND_ICONS`);
  }
  const labelSet = new Set(labels);
  const iconSet = new Set(icons);
  for (const k of labelSet) {
    if (!iconSet.has(k)) fail(`PI2 ${JS_REL} 的 KIND_LABELS 有「${k}」，但 KIND_ICONS 缺失`);
  }
  for (const k of iconSet) {
    if (!labelSet.has(k)) fail(`PI2 ${JS_REL} 的 KIND_ICONS 有「${k}」，但 KIND_LABELS 缺失`);
  }

  // 扫描全站 CSS 中定义的 --kind-<kind>-edge|ink token（兼容 _paper.css 与未来合并后的 paper.css）
  const definedTokens = new Set();
  for (const f of walkFiles(CSS_DIR_REL, ".css")) {
    const css = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
    for (const m of css.matchAll(/--kind-([a-z0-9-]+)-(edge|ink)\s*:/g)) {
      definedTokens.add(`--kind-${m[1]}-${m[2]}`);
    }
  }
  for (const k of labelSet) {
    for (const suffix of ["edge", "ink"]) {
      const tok = `--kind-${k}-${suffix}`;
      if (!definedTokens.has(tok)) {
        fail(`PI2 CSS 缺少批注配色 token「${tok}」（来自 ${JS_REL} 的 kind「${k}」）`);
      }
    }
  }
}

/* ---------------- PI8 / PI9: 论文正文小节标题 id 与唯一性 ---------------- */
function splitFrontMatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  return m ? text.slice(m[0].length) : text;
}
function stripFencedCode(text) {
  return text.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, "");
}
function paperHeadings(body) {
  const lines = body.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const atx = /^[ \t]{0,3}(#{2,3})[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(line);
    if (atx) {
      out.push({ level: atx[1].length, hasId: false, text: atx[2] });
      continue;
    }
    const html = /^[ \t]{0,3}<h([23])\b([^>]*)>/i.exec(line);
    if (html) {
      const rest = line.slice(html[0].length);
      const text = rest.replace(/<\/h[23]\s*>/i, "").replace(/<[^>]*>/g, "").trim();
      out.push({
        level: Number(html[1]),
        hasId: /(?<![\w-])id\s*=\s*["'][^"']+["']/.test(html[2]),
        text: text || "（标题文字不在本行）",
      });
      continue;
    }
    const next = lines[i + 1] || "";
    if (line.trim() && /^[ \t]{0,3}(?:={2,}|-{2,})[ \t]*$/.test(next)) {
      out.push({ level: next.trim().startsWith("=") ? 1 : 2, hasId: false, text: line.trim() });
    }
  }
  return out;
}
function allIds(body) {
  const out = [];
  for (const m of body.matchAll(/(?<![\w-])id\s*=\s*["']([^"']+)["']/g)) out.push(m[1]);
  return out;
}
function tocSelectorParts() {
  const t = readText(TOC_JS_REL);
  if (!t) return null;
  const m = /HEADING_SELECTOR\s*=\s*"([^"]*)"/.exec(t);
  if (!m) return null;
  const parts = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const mm = /^h([1-6])(?:\[id\])?$/.exec(p);
    if (!mm) return null;
    out.push({ level: Number(mm[1]), needId: /\[id\]$/.test(p) });
  }
  return out.length ? out : null;
}

const selParts = tocSelectorParts();
if (!selParts) fail(`PI8 无法从 ${TOC_JS_REL} 解析 HEADING_SELECTOR`);

const paperList = walkFiles(PAPERS_DIR_REL, ".md").filter((f) => path.basename(f) === "paper.md");
if (!paperList.length) fail(`PI8 ${PAPERS_DIR_REL} 下未找到任何 paper.md`);

let headingTotal = 0;
let idTotal = 0;
for (const f of paperList) {
  const rel = path.relative(ROOT, f);
  const body = stripFencedCode(splitFrontMatter(fs.readFileSync(f, "utf8")));
  const headings = paperHeadings(body);
  const ids = allIds(body);
  headingTotal += headings.length;
  idTotal += ids.length;

  if (selParts) {
    const uncovered = headings.filter(
      (h) =>
        selParts.some((s) => s.level === h.level) &&
        !selParts.some((s) => s.level === h.level && (!s.needId || h.hasId))
    );
    if (uncovered.length) {
      fail(`PI8 ${rel} 的小节标题缺少显式 id：「${uncovered.map((h) => h.text).join("」「")}」`);
    }
  }
  const seen = new Map();
  for (const id of ids) seen.set(id, (seen.get(id) || 0) + 1);
  const dup = [...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  if (dup.length) fail(`PI9 ${rel} 存在重复 id：「${dup.join("」「")}」`);
}

if (!headingTotal) fail("PI8 未检出任何论文小节标题");
if (!idTotal) fail("PI9 未检出任何论文正文 id");

if (problems.length) {
  console.error("论文精读交互门禁未通过：\n");
  problems.forEach((p) => console.error(`  ✗ ${p}`));
  process.exit(1);
}

console.log(
  `论文精读交互门禁通过：kind 配色 token 闭环完整，${paperList.length} 篇论文共 ${headingTotal} 个小节标题 / ${idTotal} 个唯一 id。`
);
