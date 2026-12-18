#!/usr/bin/env node
/**
 * 门禁 DL1–DL4：正文里读者看到的每一个 DOI，都必须是一个可点的溯源链接。
 *
 * 为什么要有这个门禁（2026-11-09 场次实测，不是假想）：
 *   站内 DOI 在**模板层**本来就是可点的（paper.njk / publications.njk /
 *   about.njk / extreme-precip.njk 都写成
 *   `<a href="https://doi.org/{{ doi }}" target="_blank" rel="noopener noreferrer">`），
 *   但在**正文层**（src/content 下的 .md，由 markdown-it 渲染）曾经全是死文本：
 *     · markdown-it 的 `linkify` 只认 http/https/mailto/ftp/www.，
 *       **不认裸 DOI**（`10.5281/zenodo.14632156` 没有方案名，不是一个 URL）；
 *     · 正文里当时又把 DOI 写成行内代码（`10.5281/zenodo.14632156`），
 *       于是它连「像不像链接」都不是 ⇒ 渲染成 `<code>` 死文本。
 *   ⇒ 实测（修前的产物逐页核对）：同一个 DOI `10.5281/zenodo.14632156`
 *     在**首页与 about 页是可点链接**，在**三篇博客里是 `<code>` 死文本**
 *     —— 同一个 DOI，读者在两个地方得到两种待遇。
 *   对一个学术站来说这是实打实的缺口：**读者看到的每一个 DOI 都应当是
 *   「去核对原文/数据的入口」，而不是一串需要手抄的字符。**
 *   而「改了没人守」这一族缺陷本仓已经吃过很多次（见 D110/D111/D113）：
 *   这次构造层做了自动链接，但**没有任何东西保证后来写的正文不会退回死文本**。
 *
 * 判据一览（编号用独立字母体系 DL*，各字母族互不重名）：
 *   DL1 **正文可见的 DOI 必须可点**：产物每个 HTML 页面里，
 *      **可见文本**中出现的每一个 DOI，都必须被一个
 *      `<a href="https://doi.org/<同一个 DOI>">` 包住。
 *      —— 「可见文本」= 标签之间的文字；**属性值、注释、`<script>`、`<style>`
 *      里的 DOI 一律不算**（那些不是读者读的正文：
 *      `<meta name="citation_doi" content="10.…">` 与 JSON-LD 里的
 *      `citation_doi` / `sameAs` 是机器读的字段，不是给人点的）。
 *   DL2 **DOI 链接必须带安全属性**：`target="_blank"` 与
 *      `rel="noopener noreferrer"` 两个 token 都要在（与站内其它外链同一口径：
 *      会开新浏览上下文的链接必须带这两个 token）。
 *      ⚠️ 这里**刻意不写别家门禁的判据号** —— README 事实核对门禁的判据
 *      「README 行里列的判据编号 ↔ 门禁源码」会把**两处出现的编号**都当成
 *      本门的判据号来对账；引用别家的号会被误判成「README 写错了」。
 *   DL3 **覆盖度自证 + 门禁自己没被卸掉**：至少扫到 1 个页面、至少扫到 1 个
 *      可见 DOI、至少扫到 1 个 doi.org 链接；三者任何一个为 0 ⇒ 判红
 *      （「没报错」和「没问题」长得一模一样）。另外 package.json 的 build 链
 *      里必须真的有本门禁（卸掉它 ⇒ 判红）。
 *   DL4 **扫描器自证**：合成样例走**同一条**扫描与判定路径：
 *      裸 DOI 文本 ⇒ 判红；包在**同 DOI** 的 doi.org 链接里 ⇒ 判绿；
 *      包在**别的 DOI** 的链接里 ⇒ 判红；`<script>` / 属性 / 注释里的 DOI ⇒ 不算。
 *      任何一条不成立 ⇒ 判红 —— 一条**永远不会红**的判据给出
 *      「看起来很确定的绿」，比没有判据更坏。
 *
 * ⚠️ 门禁**自带** HTML 扫描器与 DOI 识别，**不 import** 构造层的
 *   scripts/lib/doi-links.cjs —— 用被检查方自己的函数判自己，判据就没有独立性。
 *   两边各写一套是故意的：构造层管「怎么渲染」，门禁管「渲成了什么」。
 *
 * 环境变量（自测要在**副本**上注入缺陷，不能改仓库里的真文件）：
 *   SITE_DIR  —— 产物目录（默认 _site）
 *   PKG_PATH  —— package.json 的路径（默认仓库根的 package.json）
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(ROOT, "_site");
const PKG = process.env.PKG_PATH ? path.resolve(process.env.PKG_PATH) : path.join(ROOT, "package.json");

/* ---------- 判据开关（只为自测的「判据级负对照」存在，默认恒为 true）---------- */
const DL1_ON = process.env.DL1_ON !== "0";
const DL2_ON = process.env.DL2_ON !== "0";
const DL3_ON = process.env.DL3_ON !== "0";
const DL4_ON = process.env.DL4_ON !== "0";

const problems = [];
function bad(msg) {
  problems.push(msg);
}

/* ---------------------------------------------------------------------------
 * 一、自带 HTML 扫描器
 * ------------------------------------------------------------------------- */

/**
 * 识别一个标签（含属性），跳过注释与声明。
 * 返回 null 表示「这不是标签」。
 */
const TAG_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/)?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/)?>/g;

function parseAttrs(raw) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : "";
    if (!(name in attrs)) attrs[name] = value;
  }
  return attrs;
}

/**
 * 扫一个 HTML 文件，取出「可见文本块」以及每块所处的链接上下文。
 *
 * 返回 [{ text, href, target, rel, line }]：
 *   · text   —— 标签之间的文字（已剔除 script/style 内部的内容）
 *   · href   —— 若这段文字位于某个 <a> 内，则为该 <a> 的 href，否则 null
 *   · target / rel —— 同上，取自该 <a>
 *
 * 口径（与 DL1 的「可见文本」定义一致）：
 *   · `<script>` / `<style>` 的内容不是可见文本 ⇒ 整段跳过；
 *   · HTML 注释不是可见文本 ⇒ 跳过；
 *   · 属性值不是可见文本 ⇒ 跳过（只在 <a> 上取 href/target/rel 供判定用）；
 *   · **`<pre>` 里的内容也不算「叙述性正文」** ⇒ 跳过。理由很具体：
 *     论文页的 BibTeX / RIS **导出块**就是 `<pre>`，读者是要把那段
 *     `doi = {10.5281/zenodo.18041880}` **复制走**的 ⇒ 给它加链接会
 *     污染复制出来的文本（粘到文献管理软件里就带上一堆 <a>）。
 *     这是「读者可见」与「读者要复制」两种文本，必须分开对待。
 *     ⚠️ 行内 `<code>` **不豁免**：本轮要修的正是「作者随手用反引号把 DOI
 *     包起来」这一类（那不是代码样本，只是排版习惯）。
 */
function scanVisibleText(html) {
  const chunks = [];
  const stack = [];
  let pos = 0;
  let line = 1;
  let skipUntil = null; // script / style 的结束标签名

  const countLines = (s) => {
    let n = 0;
    for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
    return n;
  };

  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(html)) !== null) {
    const between = html.slice(pos, m.index);
    if (!skipUntil) {
      if (between.trim()) {
        const anchor = stack.find((e) => e.tag === "a");
        chunks.push({
          text: between,
          href: anchor ? anchor.attrs.href || null : null,
          target: anchor ? anchor.attrs.target || null : null,
          rel: anchor ? anchor.attrs.rel || null : null,
          inPre: stack.some((e) => e.tag === "pre"),
          line,
        });
      }
    }
    line += countLines(between);

    const whole = m[0];
    if (whole.startsWith("<!--") || whole.startsWith("<![CDATA[")) {
      line += countLines(whole);
      pos = TAG_RE.lastIndex;
      continue;
    }
    const closing = m[1] === "/";
    const tag = (m[2] || "").toLowerCase();
    const rawAttrs = m[3] || "";
    const selfClose = m[4] === "/";

    if (closing) {
      if (skipUntil === tag) skipUntil = null;
      const idx = stack.map((e) => e.tag).lastIndexOf(tag);
      if (idx >= 0) stack.length = idx;
    } else if (!selfClose) {
      if (!skipUntil && (tag === "script" || tag === "style")) {
        skipUntil = tag;
      } else if (!skipUntil) {
        stack.push({ tag, attrs: parseAttrs(rawAttrs) });
      }
    }
    line += countLines(whole);
    pos = TAG_RE.lastIndex;
  }
  const tail = html.slice(pos);
  if (!skipUntil && tail.trim()) {
    const anchor = stack.find((e) => e.tag === "a");
    chunks.push({
      text: tail,
      href: anchor ? anchor.attrs.href || null : null,
      target: anchor ? anchor.attrs.target || null : null,
      rel: anchor ? anchor.attrs.rel || null : null,
      inPre: stack.some((e) => e.tag === "pre"),
      line,
    });
  }
  return chunks;
}

/* ---------------------------------------------------------------------------
 * 二、自带 DOI 识别（与 scripts/lib/doi-links.cjs 各写一套，故意不共用）
 * ------------------------------------------------------------------------- */

/**
 * DOI 形态：10. + 4~9 位 registrant code + / + suffix。
 * suffix 的字符集按 Crossref 的通行写法取 `[-._;()/:A-Za-z0-9]`
 * —— **刻意不收 `}` / `,` / `"` 等**：那些是 JSON / 标点的尾巴，不是 DOI 的一部分。
 * （实测踩过：宽字符集会把 `doi = {10.5281/zenodo.18041880}` 里的 `}` 一起吃进去。）
 */
const DOI_RE = /10\.\d{4,9}\/[-\._;()/:A-Za-z0-9]+/g;

/** 去掉尾随的句读与不成对的右括号（散文里 DOI 后面常跟着句号/括号）。 */
function trimTail(raw) {
  let t = raw;
  for (;;) {
    const last = t.charAt(t.length - 1);
    if (last === "." || last === "," || last === ";" || last === ":") {
      t = t.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const opens = (t.match(/\(/g) || []).length;
      const closes = (t.match(/\)/g) || []).length;
      if (closes > opens) {
        t = t.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return t;
}

function findDois(text) {
  const out = [];
  const re = new RegExp(DOI_RE.source, "g");
  let m;
  while ((m = re.exec(text)) !== null) {
    const doi = trimTail(m[0]);
    if (!doi) continue;
    const start = m.index;
    const end = start + doi.length;
    const before = start > 0 ? text.charAt(start - 1) : "";
    const after = text.charAt(end) || "";
    if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) continue;
    out.push({ doi, offset: start });
    re.lastIndex = end;
  }
  return out;
}

function doiFromHref(href) {
  if (!href) return null;
  const m = /^https:\/\/doi\.org\/(.+)$/i.exec(href.trim());
  return m ? decodeURIComponent(m[1]) : null;
}

/* ---------------------------------------------------------------------------
 * 三、判据 DL1 / DL2：逐页逐块判定
 * ------------------------------------------------------------------------- */

function listHtmlFiles(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith("._")) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.toLowerCase().endsWith(".html")) out.push(p);
    }
  };
  walk(dir);
  return out;
}

function relPath(p) {
  return path.relative(SITE, p) || p;
}

let pagesScanned = 0;
let visibleDois = 0;
let doiLinks = 0;

if (DL1_ON || DL2_ON) {
  const files = listHtmlFiles(SITE);
  for (const file of files) {
    pagesScanned++;
    let html;
    try {
      html = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const chunks = scanVisibleText(html);
    for (const chunk of chunks) {
      if (chunk.inPre) continue; // 导出块（ BibTeX / RIS ）：读者要复制它，不判
      const hits = findDois(chunk.text);
      if (!hits.length) continue;
      const ctxDoi = doiFromHref(chunk.href);
      if (ctxDoi) doiLinks++;
      for (const hit of hits) {
        visibleDois++;
        const where = `${relPath(file)}:${chunk.line}`;
        if (DL1_ON) {
          if (!ctxDoi) {
            bad(
              `DL1 ${where} 正文里的 DOI ${hit.doi} 不是可点链接（它是一段死文本）—— ` +
                `读者看得见却点不动。写法：直接写裸 DOI（构建层会自动变成 ` +
                `https://doi.org/${hit.doi} 的链接），不要用行内代码把它包起来。`
            );
          } else if (ctxDoi !== hit.doi) {
            bad(
              `DL1 ${where} 正文里的 DOI ${hit.doi} 链接指向的是别的 DOI（${ctxDoi}）—— ` +
                `链接与文字对不上，点过去看到的不是引用的那一条。`
            );
          }
        }
        if (DL2_ON && ctxDoi === hit.doi) {
          const targetOk = (chunk.target || "").trim() === "_blank";
          const relTokens = (chunk.rel || "").trim().split(/\s+/).filter(Boolean);
          const relOk = relTokens.includes("noopener") && relTokens.includes("noreferrer");
          if (!targetOk || !relOk) {
            bad(
              `DL2 ${where} DOI 链接 ${hit.doi} 缺安全属性` +
                `（target="${chunk.target || ""}" rel="${chunk.rel || ""}"）—— ` +
                `会开新浏览上下文的链接必须带 target="_blank" 与 rel="noopener noreferrer"。`
            );
          }
        }
      }
    }
  }
}

/* ---------------------------------------------------------------------------
 * 四、判据 DL3：覆盖度自证 + 门禁自己没被卸掉
 * ------------------------------------------------------------------------- */
if (DL3_ON) {
  if (pagesScanned === 0) {
    bad(`DL3 产物目录里一个 HTML 页面都没扫到（目录 ${SITE}）—— 门禁没有落到任何东西上。`);
  }
  if (visibleDois === 0) {
    bad(
      "DL3 产物里一个可见 DOI 都没扫到 —— 门禁没有比对过任何东西。" +
        "「没报错」和「没问题」长得一模一样，没有可比对的样本就判红。"
    );
  }
  if (doiLinks === 0) {
    bad("DL3 产物里一个 doi.org 链接都没扫到 —— 没有任何一条 DOI 走的是链接路径。");
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(PKG, "utf8"));
    const build = String((pkg.scripts && pkg.scripts.build) || "");
    if (!/check:doi-links/.test(build) && !require("./lib/gate-wired.cjs").isWiredViaRunner(build, path.basename(__filename))) {
      bad(
        "DL3 package.json 的 build 链里没有 check:doi-links —— 门禁被卸掉了" +
          "（不跑的门禁不会报错，build 照样 exit 0）。"
      );
    }
  } catch (e) {
    bad(`DL3 读不到 package.json（${PKG}）：${e.message}`);
  }
}

/* ---------------------------------------------------------------------------
 * 五、判据 DL4：扫描器自证（合成样例走同一条路径）
 * ------------------------------------------------------------------------- */
if (DL4_ON) {
  const cases = [
    {
      name: "裸 DOI 文本（应判红）",
      html: "<p>DOI 10.5281/zenodo.14632156 end</p>",
      expect: "red",
    },
    {
      name: "包在同 DOI 的 doi.org 链接里（应判绿）",
      html: '<p>DOI <a href="https://doi.org/10.5281/zenodo.14632156" target="_blank" rel="noopener noreferrer">10.5281/zenodo.14632156</a> end</p>',
      expect: "green",
    },
    {
      name: "包在别的 DOI 的链接里（应判红）",
      html: '<p>DOI <a href="https://doi.org/10.9999/other">10.5281/zenodo.14632156</a> end</p>',
      expect: "red",
    },
    {
      name: "DOI 在 <script> 里（不算可见文本）",
      html: '<script>var doi = "10.5281/zenodo.14632156";</script><p>ok</p>',
      expect: "green",
    },
    {
      name: "DOI 在属性值里（不算可见文本）",
      html: '<meta name="citation_doi" content="10.5281/zenodo.14632156"><p>ok</p>',
      expect: "green",
    },
    {
      name: "DOI 在 HTML 注释里（不算可见文本）",
      html: "<!-- 10.5281/zenodo.14632156 --><p>ok</p>",
      expect: "green",
    },
    {
      name: "DOI 在 <style> 里（不算可见文本）",
      html: '<style>/* 10.5281/zenodo.14632156 */</style><p>ok</p>',
      expect: "green",
    },
  ];
  for (const c of cases) {
    const chunks = scanVisibleText(c.html);
    let flagged = 0;
    for (const chunk of chunks) {
      const hits = findDois(chunk.text);
      if (!hits.length) continue;
      const ctxDoi = doiFromHref(chunk.href);
      for (const hit of hits) {
        if (!ctxDoi || ctxDoi !== hit.doi) flagged++;
      }
    }
    const got = flagged > 0 ? "red" : "green";
    if (got !== c.expect) {
      bad(
        `DL4 扫描器自证不成立：样例「${c.name}」期望 ${c.expect}，实得 ${got}` +
          " —— 门禁对自己的扫描器失去把握，不能拿它判红别的页面。"
      );
    }
  }
}

/* ---------- 汇总 ---------- */
if (problems.length) {
  console.error("DOI 溯源链接门禁未通过：\n");
  problems.forEach((p) => console.error(`  ✗ ${p}`));
  console.error("");
  process.exit(1);
}

console.log(
  `DOI 溯源链接门禁通过：扫了 ${pagesScanned} 个页面、${visibleDois} 处可见 DOI、` +
    `${doiLinks} 个 doi.org 链接；正文里读者看到的每个 DOI 都是可点的溯源入口。`
);
