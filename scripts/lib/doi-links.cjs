#!/usr/bin/env node
/**
 * scripts/lib/doi-links.cjs · 「正文里的 DOI 一律可点」的渲染层实现
 *
 * 为什么要有它（2026-11-09 实测，不是假想）：
 *   站点里的 DOI 在**模板层**本来就是可点的（src/_includes/layouts/paper.njk、
 *   src/_includes/partials/publications.njk、src/about.njk、
 *   src/_includes/partials/extreme-precip.njk 都写成
 *   `<a href="https://doi.org/{{ doi }}" target="_blank" rel="noopener noreferrer">`），
 *   但在**正文层**（src/content 下的 .md 正文，由 markdown-it 渲染）却是死文本：
 *     · markdown-it 的 `linkify` 只认 http/https/mailto/ftp/www.，
 *       **不认裸 DOI**（`10.5281/zenodo.14632156` 不是一个 URL，它没有方案名）；
 *     · 正文里原本把 DOI 写成行内代码（`10.5281/zenodo.14632156`），
 *       于是它连「像不像链接」都不是。
 *   ⇒ 实测产物（2026-11-09，_site/ 逐页核对）：同一个 DOI
 *     `10.5281/zenodo.14632156` 在**首页与 about 页是可点链接**，
 *     在**三篇博客里全是 `<code>` 死文本**（读者看得见、点不动）。
 *   对一个学术站来说这是实打实的缺口：读者看到的每一个 DOI 都应当是
 *   **去核对原文/数据的入口**，而不是一串需要手抄的字符。
 *
 * 为什么做成「渲染层规则」而不是「每篇正文里手写 markdown 链接」：
 *   · 手写链接 = 手抄 URL = 第二份副本（改了真源忘改正文就漂移）；
 *     本站对这类病有一贯的处理办法（见 src/content/about.md 里
 *     `{{DATASET_URL}}` 那套构建期占位符、D28 记录的同一个病）。
 *   · 做成规则后：**以后新写的正文只要写出裸 DOI 就自动成链**，
 *     不需要人记得补链接 ⇒ 这就是「一处实现，将来自动纳入」。
 *
 * 口径（三条，改动它等于改契约）：
 *   ① 只认**可见文本**里的 DOI：行内代码块（`code_inline`）、围栏代码块、
 *      HTML 属性值、JSON-LD 块**一律不碰**（那些不是读者读的正文，
 *      而且 `<code>` 里的 DOI 是作者**故意**标成代码的，改它等于改作者的意思）。
 *   ② 已经在链接里的 DOI **不重复包**（否则会产出嵌套 <a>，那是坏 HTML）。
 *   ③ 生成的链接必须带 `target="_blank"` 与 `rel="noopener noreferrer"`：
 *      与站内其它外链同一口径（门禁 GA1/GA2 守着「会开新浏览上下文的链接
 *      必须带这两个 token」，这里生成的链接当然也要合规）。
 *
 * ⚠️ 本文件是**构造层**。判「DOI 有没有变成链接」的门禁是
 *   scripts/check-doi-links.cjs，它**自带**一套独立的 DOI 识别与扫描逻辑，
 *   **不 import 本文件** —— 用被检查方自己的函数判自己，判据就没有独立性。
 */
"use strict";

/* ---------- DOI 形态 ----------
 * 权威形态（Crossref 建议）：`10.` + 4~9 位 registrant code + `/` + suffix。
 * suffix 允许字母、数字与 `. - _ ; ( ) : /`。
 * 这里用「宽松后缀 + 尾部清理」而不是逐字符白名单：真实 DOI 出现过
 * 括号、冒号、分号等字符，逐字符白名单会把合法 DOI 切一半。
 */
const DOI_PATTERN = /10\.\d{4,9}\/[^\s<>"'`]+/g;

/* 生成链接时用的属性（与站内模板里的外链同一口径）。 */
const DOI_LINK_ATTRS = [
  ["target", "_blank"],
  ["rel", "noopener noreferrer"],
];

/**
 * 去掉 DOI 后面**不属于 DOI** 的尾随字符。
 * 散文里 DOI 后面常跟着句号或右括号：
 *   "DOI 10.5194/essd-17-3987-2025."  ⇒ 尾号是句点，不是 DOI 的一部分
 *   "(10.5281/zenodo.14632156)"        ⇒ 尾号是成对的右括号，也不属于 DOI
 * 但 DOI 内部允许括号（`10.1002/(SICI)1097-…`），所以右括号只有在
 * **不成对**时才剥掉。
 */
function trimDoiSuffix(raw) {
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

/**
 * markdown-it 插件：把 inline token 流里的裸 DOI 换成链接 token。
 *
 * 为什么在 **core 规则**层做，而不是加一条 inline 规则：
 *   inline 规则拿不到「当前文本是不是在某个链接里」这个上下文，
 *   会把 `[10.1/x](https://y)` 的**链接文字**也包一层 ⇒ 产出嵌套 <a>。
 *   core 规则拿得到整条 token 流，可以按 link_open/link_close 配对判断深度。
 */
function doiLinkPlugin(md) {
  md.core.ruler.push("doi_link", (state) => {
    for (const tok of state.tokens) {
      if (tok.type !== "inline" || !Array.isArray(tok.children)) continue;
      const out = [];
      let linkDepth = 0;
      for (const child of tok.children) {
        if (child.type === "link_open") linkDepth += 1;
        if (child.type === "link_close") linkDepth -= 1;
        // 只处理**不在链接里**的纯文本 token
        if (child.type !== "text" || linkDepth > 0) {
          out.push(child);
          continue;
        }
        const text = child.content;
        if (!text || text.indexOf("10.") === -1) {
          out.push(child);
          continue;
        }
        const re = new RegExp(DOI_PATTERN.source, "g");
        let cursor = 0;
        let match;
        let changed = false;
        while ((match = re.exec(text)) !== null) {
          const raw = match[0];
          const doi = trimDoiSuffix(raw);
          if (!doi) continue;
          const start = match.index;
          const end = start + doi.length;
          // DOI 前后的字符若是字母/数字，说明它只是更长 token 的一部分
          const before = start > 0 ? text.charAt(start - 1) : "";
          const after = text.charAt(end) || "";
          if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) continue;
          if (start > cursor) {
            const pre = new state.Token("text", "", 0);
            pre.content = text.slice(cursor, start);
            out.push(pre);
          }
          const open = new state.Token("link_open", "a", 1);
          open.attrs = [["href", "https://doi.org/" + doi]].concat(DOI_LINK_ATTRS);
          out.push(open);
          const label = new state.Token("text", "", 0);
          label.content = doi;
          out.push(label);
          const close = new state.Token("link_close", "a", -1);
          out.push(close);
          cursor = end;
          changed = true;
          re.lastIndex = end;
        }
        if (!changed) {
          out.push(child);
          continue;
        }
        if (cursor < text.length) {
          const tail = new state.Token("text", "", 0);
          tail.content = text.slice(cursor);
          out.push(tail);
        }
      }
      tok.children = out;
    }
    return true;
  });
  return md;
}

module.exports = {
  DOI_PATTERN,
  DOI_LINK_ATTRS,
  trimDoiSuffix,
  doiLinkPlugin,
};
