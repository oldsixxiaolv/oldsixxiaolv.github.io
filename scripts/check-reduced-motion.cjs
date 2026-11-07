#!/usr/bin/env node
/**
 * 减少动效门禁 —— 守住「用户说少动，站点就少动」这件事（判据 RM1–RM5）。
 *
 * 为什么要有这道门禁（2026-11-07 场次体检坐实的缺口，不是假想）：
 *   本场次把全仓动效相关的东西逐处点了一遍，实测现状：
 *     · 9 个源文件在用 `prefers-reduced-motion`
 *       （base.njk / a11y.css / base.css / components/_card.css /
 *         components/_nav.css / pages.css / paper-reader.css /
 *         home-chart.js / main.js）；
 *     · 现状**其实是好的**：`a11y.css` 与 `base.css` 各有一份**通配兜底块**
 *       （`*, *::before, *::after` + `!important`），把全站的 animation 与
 *       transition 时长压到 0.01ms；`components/_nav.css`、`components/_card.css`、
 *       `pages.css` 用 `@media (prefers-reduced-motion: no-preference)` 把显式动画
 *       圈起来；`main.js` 读 `matchMedia("(prefers-reduced-motion: reduce)")`。
 *   ⇒ 但**全仓没有任何一道门禁覆盖这一格** —— 那些写法今天全靠"作者记得"，
 *     没有任何东西会在下一次改动把它们弄丢。
 *     本仓反复修的那一族缺陷（「看起来在、其实不生效」）在这里长这样：
 *     把 `a11y.css` 里的 reduce 块删掉，build 照样全绿。
 *   ⇒ 本道门禁只做**看守**，不改动效实现：站内一个字节都不改。
 *
 * 五条判据（编号用独立字母体系 RM*，与既有各族均不同名：
 *   门禁接线门禁的 GW*、README 门禁的 RD*、产物洁净度的 AH*、
 *   发布落点的 DP*、焦点环的 FC*、CSS 发布的 CS* 等）：
 *
 *   RM1 **整站兜底必须在** —— 必须存在一个 `@media (prefers-reduced-motion: reduce)`
 *        块，且该块里有一条**通配选择器**（`*`）的规则，这条规则里含能压住动效的
 *        声明（`animation-duration` / `transition-duration` /
 *        `animation-iteration-count`，或 `animation: none` / `transition: none`）。
 *        口径是**整站级**而不是「每个样式表各有一个」——
 *        CSS 是全站共享的：`print.css` 有 transition 与 animation 却没有自己的
 *        reduce 块（它靠 `a11y.css` 的通配兜底罩住），按文件判必然假红。
 *        为什么非要**通配**：只有通配兜底才挡得住「后来新加的动效」；
 *        只覆盖少数选择器的块挡不住。
 *
 *   RM2 **滚动驱动动画必须被显式门控** —— 凡是写了 `animation-timeline` 属性
 *        （滚动驱动动画）的声明，必须落在 `@media (prefers-reduced-motion: no-preference)`
 *        这类「明确允许动效」的块里。
 *        理由：滚动驱动动画的进度由滚动位置决定，**`animation-duration` 压不住它**
 *        ⇒ 通配兜底对它无效 ⇒ 只能靠 `no-preference` 整块关掉。
 *        现状 `components/_nav.css` 的 topbar 滚动效果正是这样做的。
 *
 *   RM3 **JS 侧动效必须读偏好** —— 凡是含 `requestAnimationFrame` 的 JS 文件，
 *        必须出现 `prefers-reduced-motion`。
 *        理由：JS 驱动的动画完全不受 CSS 媒体查询管 ⇒ 只能由脚本自己读偏好。
 *
 *   RM4 **覆盖度自证** —— 扫到的样式表数、脚本数都不得低于下限，且至少有一张
 *        样式表真的含动效声明。一处都没比过 ⇒ 「通过」是**空跑**，
 *        空跑的门禁等于没有门禁。
 *
 *   RM5 **多份兜底不得分叉** —— 若站上有多份**通配** reduce 兜底块，它们声明的内容
 *        必须一致。
 *        理由：`base.css`（内联进 head）与 `a11y.css`（异步换装）各有一份，
 *        两份的**加载时机不同** ⇒ 一旦内容分叉，实际生效的那份取决于加载顺序，
 *        而不是取决于作者写了什么。
 *
 * ⚠️ **假红清单**（实现前先列，判据才敢收窄）：
 *   ① `print.css` 有 1 条 transition 与 1 条 animation，但**没有**自己的 reduce 块
 *      —— 正常：它被 `a11y.css` 的通配兜底罩住 ⇒ 判据必须是整站级。
 *   ② `@supports (animation-timeline: scroll())` 里的 `animation-timeline` 是
 *      **特性查询**、不是属性声明 —— 不得当成「滚动驱动动画」判红。
 *   ③ `animation-timeline: none` 是**显式关闭**滚动驱动动画 —— 不判红。
 *   ④ JS 注释里写的 `requestAnimationFrame` 不是真在用 —— 不得触发 RM3。
 *   ⑤ JS 注释里写「这里读过 prefers-reduced-motion」**不算读过** ——
 *      必须真在代码里出现该字符串，否则 RM3 照样判红。
 *
 * ⚠️ **诚实边界**（写清楚才算数）：
 *   · 本门禁判的是**源码**（`src/assets/css/` 与 `src/assets/js/`），
 *     不是产物：产物里 `components.css` 是拼接产物、`base.css` 与
 *     `paper-reader.css` 被内联进 HTML，按产物扫会得到一份不完整的视图。
 *     「样式表有没有真的发布出去」由 CSS 发布门禁（CS*）管，两条门禁各管一段。
 *   · RM3 判的是「文件里出现了 `prefers-reduced-motion`」，**不判**它是否真的
 *     用在了正确的地方（那需要读控制流，超出静态检查的能力）。
 *   · RM1 判的是**通配兜底存在且含压制声明**，不判这份兜底是否足以覆盖
 *     某一种具体动画（每种动画的覆盖关系由 RM2 单独管）。
 *
 * 环境变量（自测要在**副本**上注入缺陷，不能改仓库里真的那些文件）：
 *   RM_CSS_DIR —— 样式表源码目录（默认 `src/assets/css`）。
 *   RM_JS_DIR  —— 脚本源码目录（默认 `src/assets/js`）。
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const CSS_DIR = process.env.RM_CSS_DIR
  ? path.resolve(process.env.RM_CSS_DIR)
  : path.join(ROOT, "src", "assets", "css");
const JS_DIR = process.env.RM_JS_DIR
  ? path.resolve(process.env.RM_JS_DIR)
  : path.join(ROOT, "src", "assets", "js");

/* 判据开关：存在的唯一理由是自测的负对照要把某一条判据**单独**卸掉，
   证明「那一档的红确实是它判出来的」。默认值恒为 true。 */
const RM1_ON = true;
const RM2_ON = true;
const RM3_ON = true;
const RM4_ON = true;
const RM5_ON = true;

/* RM4 的覆盖度下限（低于这些数说明扫描面被收窄或枚举坏了，不是「没问题」）。 */
const MIN_CSS_FILES = 10;
const MIN_JS_FILES = 5;

const problems = [];
const fail = (id, msg) => problems.push({ id, msg });

/* ================= 工具：枚举 ================= */

function walk(dir, acc) {
  acc = acc || [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (_) {
    return acc;
  }
  for (const e of entries) {
    if (e.name.startsWith("._")) continue; // macOS 的 AppleDouble 资源叉
    if (e.name === ".DS_Store") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (e.isFile()) acc.push(p);
  }
  return acc;
}

function relOf(base, abs) {
  return path.relative(base, abs).split(path.sep).join("/");
}

/* ================= 工具：CSS 注释与解析 ================= */

/**
 * 把 CSS 注释替换成等长空格（**保留换行** ⇒ 行号不漂）。
 */
function stripCssComments(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") {
      let j = i + 2;
      while (j < n && !(text[j] === "*" && text[j + 1] === "/")) j++;
      const end = Math.min(j + 2, n);
      for (let k = i; k < end; k++) out += text[k] === "\n" ? "\n" : " ";
      i = end;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** 一个 at-rule 前缀属于哪一类块。 */
function classifyPrelude(prelude) {
  if (!prelude.startsWith("@")) return "rule";
  const name = /^@([a-zA-Z-]+)/.exec(prelude);
  const kind = name ? name[1].toLowerCase() : "";
  if (kind === "media") return "media";
  if (kind === "supports") return "supports";
  if (kind === "keyframes" || kind === "-webkit-keyframes") return "keyframes";
  return "at";
}

/** `@media (...)` 的条件部分（去掉 `@media` 关键字）。 */
function mediaCond(prelude) {
  return prelude.replace(/^@media\s*/i, "").trim();
}

/** 去掉 `not (...)` 包裹 —— `not (prefers-reduced-motion: reduce)` 的语义与 reduce 相反。 */
function stripNot(cond) {
  return cond.replace(/not\s*\([^)]*\)/gi, " ");
}

/** 这个 media 条件是不是「用户明确要求减少动效」。 */
function isReduceCond(cond) {
  return /prefers-reduced-motion\s*:\s*reduce(?![\w-])/i.test(stripNot(cond));
}

/**
 * 这个 media 条件是不是「明确允许动效」。
 * `no-preference` 是明确允许；`not (…: reduce)` 也是允许（它恰好等价于 no-preference）。
 */
function isAllowMotionCond(cond) {
  if (/prefers-reduced-motion\s*:\s*no-preference(?![\w-])/i.test(stripNot(cond))) return true;
  return /not\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i.test(cond);
}

/**
 * 解析一份 CSS：抽出嵌套块与声明。
 *
 * 返回 { root, decls }：
 *   · decls 是**全部**声明（含 prop / value / line / mediaChain / ownerId）。
 *   · 每个块带 rules（直接子规则）与 decls（直接属于该块的声明）。
 *
 * 为什么不用正则硬找：RM2 要判「这条声明在不在某个 media 块里」，
 * 必须知道嵌套结构；而 `@supports (animation-timeline: scroll())` 这种
 * 特性查询里的 `animation-timeline` 又必须被当成**不是声明** ⇒ 只能顺着
 * 分隔符走。
 */
function parseCss(text) {
  const root = { id: 0, type: "root", prelude: "", cond: "", rules: [], children: [], decls: [] };
  let nextId = 1;
  const stack = [root];
  const allDecls = [];
  let buf = "";
  let bufLine = 1;
  let depth = 0;
  let line = 1;
  const n = text.length;
  let i = 0;

  const flushDecl = () => {
    const s = buf.trim();
    const ln = bufLine;
    buf = "";
    if (!s) return;
    const c = s.indexOf(":");
    if (c < 0) return;
    const prop = s.slice(0, c).trim();
    const value = s.slice(c + 1).trim();
    if (!prop || !/^[-_a-zA-Z][-_a-zA-Z0-9]*$/.test(prop)) return;
    const owner = stack[stack.length - 1];
    const decl = {
      prop,
      value,
      line: ln,
      ownerId: owner.id,
      mediaChain: stack.filter((b) => b.type === "media").map((b) => b.cond),
    };
    owner.decls.push(decl);
    allDecls.push(decl);
  };

  while (i < n) {
    const ch = text[i];
    if (ch === "\n") {
      line++;
      buf += ch;
      i++;
      continue;
    }
    if (ch === "(") {
      depth++;
      buf += ch;
      i++;
      continue;
    }
    if (ch === ")") {
      depth--;
      buf += ch;
      i++;
      continue;
    }
    if (ch === "{") {
      const prelude = buf.trim();
      buf = "";
      const type = classifyPrelude(prelude);
      const block = {
        id: nextId++,
        type,
        prelude,
        cond: type === "media" ? mediaCond(prelude) : "",
        rules: [],
        children: [],
        decls: [],
      };
      stack[stack.length - 1].children.push(block);
      stack.push(block);
      bufLine = line;
      i++;
      continue;
    }
    if (ch === "}") {
      flushDecl();
      if (stack.length > 1) stack.pop();
      bufLine = line;
      i++;
      continue;
    }
    if (ch === ";") {
      if (depth === 0) flushDecl();
      else buf += ch;
      bufLine = line;
      i++;
      continue;
    }
    if (buf === "") bufLine = line;
    buf += ch;
    i++;
  }
  flushDecl();
  return { root, decls: allDecls };
}

/** 选择器里有没有通配（`*`）—— 通配兜底才是「挡得住后来新加的动效」的那种。 */
function selectorHasWildcard(selector) {
  return selector.split(",").some((part) => {
    const s = part.trim();
    if (!s) return false;
    if (s[0] === "*") return true; // * / *::before / *.card
    return /(^|[\s>+~])\*(::?[\w-]+)?\s*($|[>+~])/.test(s);
  });
}

/** 这条声明能不能压住**动画**（keyframes / animation 简写）。 */
function suppressesAnimation(decl) {
  if (decl.prop === "animation-duration") return true;
  if (decl.prop === "animation-iteration-count") return true;
  if (decl.prop === "animation-name") return true;
  if (decl.prop === "animation") return /\bnone\b/i.test(decl.value);
  return false;
}

/** 这条声明能不能压住**过渡**（transition 简写）。 */
function suppressesTransition(decl) {
  if (decl.prop === "transition-duration") return true;
  if (decl.prop === "transition") return /\bnone\b/i.test(decl.value);
  return false;
}

/** 一条规则的「内容签名」—— 用于比较两份兜底是否分叉。 */
function ruleSignature(rule) {
  return rule.decls
    .map((d) => `${d.prop}: ${d.value}`)
    .sort()
    .join(" | ");
}

/* ================= 工具：JS 注释 ================= */

/**
 * 把 JS 注释替换成空格（**字符串内容原样保留** ——
 * `matchMedia("(prefers-reduced-motion: reduce)")` 的偏好字符串就在字符串里）。
 *
 * ⚠️ 已知边界：正则字面量里的 `//` 会被当成行注释（本仓不存在这种写法）。
 */
function stripJsComments(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  let state = "code";
  while (i < n) {
    const ch = text[i];
    const nx = text[i + 1];
    if (state === "code") {
      if (ch === "/" && nx === "/") {
        state = "line";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && nx === "*") {
        state = "block";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        state = ch === "'" ? "sq" : ch === '"' ? "dq" : "tpl";
        out += ch;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out += ch;
      } else out += " ";
      i++;
      continue;
    }
    if (state === "block") {
      if (ch === "*" && nx === "/") {
        state = "code";
        out += "  ";
        i += 2;
        continue;
      }
      out += ch === "\n" ? "\n" : " ";
      i++;
      continue;
    }
    /* 字符串：内容保留，只处理转义与闭合。 */
    out += ch;
    i++;
    if (ch === "\\") {
      if (i < n) {
        out += text[i];
        i++;
      }
      continue;
    }
    if ((state === "sq" && ch === "'") || (state === "dq" && ch === '"') || (state === "tpl" && ch === "`")) {
      state = "code";
    }
  }
  return out;
}

/* ================= 扫源码 ================= */

const cssFiles = walk(CSS_DIR).filter((f) => f.endsWith(".css"));
const jsFiles = walk(JS_DIR).filter((f) => f.endsWith(".js"));

/** 每张样式表的解析结果。 */
const cssParsed = [];
for (const f of cssFiles) {
  let raw = "";
  try {
    raw = fs.readFileSync(f, "utf8");
  } catch (_) {
    continue;
  }
  const rel = relOf(CSS_DIR, f);
  const parsed = parseCss(stripCssComments(raw));
  cssParsed.push({ rel, parsed });
}

/** 每张样式表里的「通配 reduce 兜底规则」。 */
const wildcardFallbacks = [];
for (const { rel, parsed } of cssParsed) {
  for (const block of parsed.root.children) {
    if (block.type !== "media" || !isReduceCond(block.cond)) continue;
    for (const rule of block.children) {
      if (rule.type !== "rule") continue;
      if (!selectorHasWildcard(rule.prelude)) continue;
      wildcardFallbacks.push({ rel, block, rule });
    }
  }
}

/* ================= RM1：整站通配兜底必须在 ================= */

if (RM1_ON) {
  /* 兜底必须**两侧都压**：只压 transition、不压 animation 的块，
     挡不住后来新加的 keyframes 动画 ⇒ 那不算兜底。
     ⚠️ 这条收紧前先列过假红清单：站点若将来完全没有动画，
        「动画侧无声明」就不该判红 —— 但本站**有**动画（RM4 会自证这一点），
        所以「动画侧没被压住」是真实缺陷，不是假红。 */
  const strong = wildcardFallbacks.filter(
    (w) =>
      w.rule.decls.some(suppressesAnimation) && w.rule.decls.some(suppressesTransition)
  );
  if (!strong.length) {
    const detail = wildcardFallbacks.length
      ? `认出了 ${wildcardFallbacks.length} 条通配 reduce 规则，但它们**没有一条**同时压住动画与过渡` +
        `（动画侧要 animation-duration / animation-iteration-count / animation: none；` +
        `过渡侧要 transition-duration / transition: none）`
      : "全站没有找到「选择器含 `*` 的 `@media (prefers-reduced-motion: reduce)` 规则」";
    fail(
      "RM1",
      `全站缺少减少动效的通配兜底 —— ${detail}。` +
        `通配兜底（` +
        "`*, *::before, *::after` + `!important`）才是挡得住「后来新加的动效」的那一层；" +
        `只覆盖少数选择器的块挡不住。修法：在 \`a11y.css\` 或 \`base.css\` 里补回通配 reduce 块。`
    );
  }
}

/* ================= RM2：滚动驱动动画必须被显式门控 ================= */

if (RM2_ON) {
  const offenders = [];
  for (const { rel, parsed } of cssParsed) {
    for (const d of parsed.decls) {
      if (d.prop !== "animation-timeline") continue;
      if (/^\s*none\s*$/i.test(d.value)) continue; // 显式关闭滚动驱动动画
      const allowed = d.mediaChain.some(isAllowMotionCond);
      if (allowed) continue;
      offenders.push({ rel, line: d.line, value: d.value });
    }
  }
  if (offenders.length) {
    const first = offenders[0];
    fail(
      "RM2",
      `有 ${offenders.length} 处滚动驱动动画（animation-timeline）没有被「允许动效」的 media 块门控 —— ` +
        `第一处在「${first.rel}」第 ${first.line} 行（${first.value}）。` +
        `滚动驱动动画的进度由滚动位置决定，**\`animation-duration\` 压不住它** ⇒ ` +
        `通配兜底对它无效 ⇒ 必须整块放进 ` +
        "`@media (prefers-reduced-motion: no-preference)`。修法：给它套上那层 media 包裹。"
    );
  }
}

/* ================= RM3：JS 侧动效必须读偏好 ================= */

/* 扫描面：哪些脚本用了 requestAnimationFrame（**无条件扫** ——
   RM3 关掉时也要能报出扫描面，否则负对照那一档的输出会自相矛盾）。 */
const rafScripts = [];
for (const f of jsFiles) {
  let raw = "";
  try {
    raw = fs.readFileSync(f, "utf8");
  } catch (_) {
    continue;
  }
  const code = stripJsComments(raw);
  if (!/\brequestAnimationFrame\b/.test(code)) continue;
  rafScripts.push({ rel: relOf(JS_DIR, f), code });
}

if (RM3_ON) {
  const offenders = rafScripts.filter((s) => !s.code.includes("prefers-reduced-motion"));
  if (offenders.length) {
    fail(
      "RM3",
      `有 ${offenders.length} 个用 requestAnimationFrame 的脚本没有读 prefers-reduced-motion —— ` +
        `${offenders.map((s) => `「${s.rel}」`).join("、")}。` +
        `JS 驱动的动画完全不受 CSS 媒体查询管 ⇒ 只能由脚本自己读偏好` +
        `（matchMedia("(prefers-reduced-motion: reduce)")）。`
    );
  }
}

/* ================= RM4：覆盖度自证 ================= */

if (RM4_ON) {
  const missing = [];
  if (cssFiles.length < MIN_CSS_FILES) {
    missing.push(`样式表 ${cssFiles.length} 张（至少要 ${MIN_CSS_FILES} 张）`);
  }
  if (jsFiles.length < MIN_JS_FILES) {
    missing.push(`脚本 ${jsFiles.length} 个（至少要 ${MIN_JS_FILES} 个）`);
  }
  let motionFiles = 0;
  for (const { parsed } of cssParsed) {
    const hasMotion =
      parsed.decls.some((d) => d.prop === "animation" || d.prop === "transition" || d.prop === "animation-timeline") ||
      parsed.root.children.some((b) => b.type === "keyframes");
    if (hasMotion) motionFiles++;
  }
  if (motionFiles === 0) {
    missing.push("含动效声明的样式表 0 张（至少要 1 张）");
  }
  if (missing.length) {
    fail(
      "RM4",
      `本门禁几乎没比过任何东西 —— ${missing.join("；")}。` +
        `扫描面被收窄或枚举坏了，此时「通过」是**空跑**，空跑的门禁等于没有门禁。`
    );
  }
}

/* ================= RM5：多份兜底不得分叉 ================= */

if (RM5_ON) {
  const bySig = new Map();
  for (const w of wildcardFallbacks) {
    const sig = ruleSignature(w.rule);
    if (!bySig.has(sig)) bySig.set(sig, []);
    bySig.get(sig).push(w);
  }
  if (bySig.size > 1) {
    const groups = [...bySig.values()].map((g) => g.map((w) => `${w.rel}（第 ${w.rule.decls[0] ? w.rule.decls[0].line : "?"} 行起）`).join("、"));
    fail(
      "RM5",
      `站上有多份内容**不一致**的通配 reduce 兜底块 —— 分成 ${bySig.size} 组：` +
        groups.map((g, i) => `第 ${i + 1} 组：${g}`).join("；") +
        `。两份兜底的加载时机不同（内联的先到、异步换装的后到）⇒ 一旦分叉，` +
        `实际生效的那份取决于加载顺序，而不是取决于作者写了什么。修法：让它们保持一致。`
    );
  }
}

/* ================= 汇总 ================= */

if (problems.length) {
  console.error("减少动效门禁未通过：\n");
  problems.forEach((p) => console.error(`  · ${p.id}：${p.msg}`));
  console.error("");
  process.exit(1);
}

console.log(
  `减少动效门禁通过：扫到 ${cssFiles.length} 张样式表、${jsFiles.length} 个脚本` +
    `（其中用 requestAnimationFrame 的 ${rafScripts.length} 个）；` +
    `通配 reduce 兜底 ${wildcardFallbacks.length} 处（内容一致）；` +
    `滚动驱动动画已全部门控。`
);
