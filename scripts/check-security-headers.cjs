#!/usr/bin/env node
/**
 * 门禁 SEC1–SEC6：站内自己声明的、**浏览器真的会执行**的那几行安全响应头。
 *
 * 为什么要有这道门禁（2026-11-21 场次实测，不是假想）：
 *   本站是**静态站**，发布在 GitHub Pages 上 ⇒ **响应头不是仓里能写的东西**：
 *   GitHub Pages 不读 `_headers` / `_headers`（那是 Netlify / Cloudflare Pages 的机制），
 *   仓里也没有 nginx / Caddy 之类的配置 ⇒ 能在站内落地的**只有 `<meta http-equiv>`**。
 *   ⇒ 于是问题变成一句话：**那几行 meta，浏览器到底认不认？**
 *
 *   2026-11-21 一手实测线上 `https://github.lvyihang.xyz/` 的响应头：
 *     · `strict-transport-security: max-age=31556952` ✔（GitHub/Fastly 边缘加的，**不在仓里**）
 *     · **没有** `x-content-type-options`
 *     · **没有** `referrer-policy`
 *     · **没有** `content-security-policy` / `x-frame-options` / `permissions-policy`
 *   ⇒ 「仓里能加的那两条」**一条都没加**。
 *
 *   ⚠️ 这不是新问题，是**迁移时丢掉的**：本仓的旧形态是一个 Flask 后端
 *   （`_archive/meteohub-legacy/` 里的 `server.py`），它在 2026-10-20 那轮
 *   逐条写明了 `X-Content-Type-Options: nosniff` / `X-Frame-Options: DENY` /
 *   `Referrer-Policy: strict-origin-when-cross-origin` / CSP 四件套
 *   （存档：`SECURITY_AUDIT_BACKEND.md` §安全响应头表）。
 *   ⇒ 站点改成静态托管后，**能靠服务端加的那几条（X-Frame-Options / CSP）没了，
 *   本来也能靠 meta 加的那两条（nosniff / referrer-policy）也跟着一起没了**，
 *   而**没有任何门禁记得它们存在过** ⇒ 「今天恰好没有」被当成了「被守着」。
 *
 *   ⚠️ 本门禁**只管两条**：因为只有这两条**用 meta 真的生效**。
 *   其余三条的边界必须写清楚，否则会掉进「看着在、其实不生效」那一族：
 *     · `X-Frame-Options` —— **meta 设不了**（浏览器只认响应头）⇒ 只能靠边缘网关
 *     · `Permissions-Policy` —— **meta 设不了**（规范写明只走响应头）⇒ 同上
 *     · `Content-Security-Policy` —— meta **部分**生效（`frame-ancestors` /
 *       `report-uri` / `sandbox` 在 meta 里**被忽略**），而本站有内联的关键 CSS
 *       与内联的主题脚本 ⇒ 一份不带 `'unsafe-inline'` 的 CSP 会**直接把站点打挂**，
 *       一份带了的 CSP 又几乎不挡什么 ⇒ **本轮不落 CSP**
 *   ⇒ 这三条的处置归**待拍板 57**（要不要给域名套 Cloudflare 以加自定义安全响应头），
 *     **本门禁不代拍**；但它们**必须每次跑都被人看见**（判据 SEC6），
 *     否则「以为加了」和「知道没加」在日志里长得一模一样。
 *
 * 判据一览（编号用独立字母体系 SEC*，与各字母族互不重名）：
 *   SEC1 **`X-Content-Type-Options: nosniff` 必须由 meta 声明**：
 *      每个 HTML 产物的 `<head>` 里**恰好一条** `http-equiv="X-Content-Type-Options"`，
 *      且 `content` 逐字等于 `nosniff`（头名大小写不敏感，**值逐字比**）。
 *      —— 少一条 / 多一条 / 值被改弱（如 `none`）/ 值里夹了别的 token，一律判红。
 *      为什么值得管：没有它，浏览器会**猜**内容的 MIME 类型
 *      （把某个被当成文本的响应按 HTML 解析是这条头的历史用途）。
 *   SEC2 **`Referrer-Policy: strict-origin-when-cross-origin` 必须由 meta 声明**：
 *      形状同 SEC1。理由：站上有大量**站外**链接（出版商落地页、DOI、数据集），
 *      这条头决定**从本站点出去时 Referer 里带不带本站的路径**。
 *   SEC3 **`http-equiv` 白名单**：产物里出现的**每一条** `http-equiv`，
 *      都必须在本门禁的白名单里（当前就那两条）⇒
 *      多出 `refresh`（跳转面）、`set-cookie`（本不该出现在产物里）等一律判红。
 *      —— 白名单是**显式**的：将来要加第三条，必须**改这一处**，而不是「谁想加谁加」。
 *   SEC4 **覆盖度自证 + 门禁自己没被卸掉**：
 *      至少扫到 1 个 HTML 页面、至少扫到 1 条 `http-equiv` meta
 *      （任何一个为 0 ⇒ 判红「这一档**不成立**」，不是「没问题」）；
 *      另外 `package.json` 的 build 链里必须真的有本门禁
 *      （不跑的门禁不会报错，build 照样 exit 0）。
 *   SEC5 **这些 meta 必须落在 `<head>` 里**：`<meta http-equiv>` **只在 head 里生效**，
 *      落在 body 里会被浏览器**静默忽略** ⇒ 「看着在、其实不生效」那一族。
 *      ⇒ 页面没有 `<head>` 同样判红。
 *   SEC6 **「meta 设不了的那几条」不许被悄悄清空**：
 *      门禁里那份提醒清单必须非空，且必须**点名** `X-Frame-Options` /
 *      `Permissions-Policy` / `Content-Security-Policy` ⇒ 清单被清空或改名 ⇒ 判红；
 *      并且这三条**每次跑都要打印出来**（不是只在失败时打印）——
 *      「边界被人看见」和「边界被记在某个人的脑子里」不是一回事。
 *
 * ⚠️ **诚实边界**（写清楚才算数）：
 *   · 本门禁**只验源码与产物**，**不验浏览器**：它保证的是「那两行 meta 在
 *     `<head>` 里、值逐字正确」，不是「浏览器一定按它执行」
 *     （浏览器认不认这两个 http-equiv 是平台事实，本仓改不了）。
 *   · 它**管不了** GitHub Pages 边缘加的头（HSTS 那一类）：那些不在仓里，
 *     由 `scripts/check-live-site.cjs` 的线上核查门禁去验。
 *   · 它**不覆盖**非 HTML 产物（feed / sitemap / bib / ris）—— 那几个没有 head。
 *
 * 环境变量（自测要在**副本**上注入缺陷，不能改仓库里的真文件）：
 *   SITE_DIR           —— 产物目录（默认 _site）
 *   PKG_PATH           —— package.json 的路径（默认仓库根的 package.json）
 *   SEC_REMINDER_OVERRIDE —— **仅供自测**：用 JSON 数组覆盖「meta 设不了的那几条」，
 *                        用来证明 SEC6 真的会红。生产路径不读它。
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(ROOT, "_site");
const PKG = process.env.PKG_PATH ? path.resolve(process.env.PKG_PATH) : path.join(ROOT, "package.json");

/* ---------- 判据开关（只为自测的「判据级负对照」存在，默认恒为 true）---------- */
const SEC1_ON = process.env.SEC1_ON !== "0";
const SEC2_ON = process.env.SEC2_ON !== "0";
const SEC3_ON = process.env.SEC3_ON !== "0";
const SEC4_ON = process.env.SEC4_ON !== "0";
const SEC5_ON = process.env.SEC5_ON !== "0";
const SEC6_ON = process.env.SEC6_ON !== "0";

const problems = [];
function bad(msg) {
  problems.push(msg);
}

/* ---------------------------------------------------------------------------
 * 一、这份门禁的「真源」：本站用 meta 声明的那两条头
 * ------------------------------------------------------------------------- */

/**
 * 本站**用 meta 声明**的头：规范名（小写，作为键）→ 必须逐字相等的 content 值。
 *
 * ⚠️ 头名用小写做键：HTTP 头名大小写不敏感，而 `<meta http-equiv>` 的
 *   值在浏览器眼里也是按头名不敏感地匹配的 ⇒ 判据按小写比才不会误伤
 *   `Referrer-Policy` / `referrer-policy` 两种写法。
 * ⚠️ **值逐字比**（不是「包含」）：`nosniff` 里夹一个别的 token，
 *   浏览器对多 token 的值如何解释并不是本仓能确定的 ⇒ 含糊即判红。
 */
const REQUIRED_META = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

/** 产物里允许出现的 `http-equiv`（规范名小写）—— 显式白名单，不是「随便」。 */
const ALLOWED_HTTP_EQUIV = new Set(Object.keys(REQUIRED_META));

/**
 * **meta 设不了、只能靠边缘网关**的那几条 —— 每次跑都要打印出来（SEC6）。
 *
 * ⚠️ 这份清单是「本轮明确知道没做什么」的书面记录：
 *   把它删掉或改名 ⇒ SEC6 判红 ⇒ 「我们没做」这件事不会从日志里消失。
 */
const META_UNSETTABLE = [
  "X-Frame-Options",
  "Permissions-Policy",
  "Content-Security-Policy",
];

/* ---------------------------------------------------------------------------
 * 二、扫产物
 * ------------------------------------------------------------------------- */

/** 注释 / `<script>` / `<style>` 的区间 —— 这些地方出现 `<meta` 不算标签。 */
function ignoredRanges(html) {
  const ranges = [];
  const re = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}

function inRanges(idx, ranges) {
  for (const [a, b] of ranges) if (idx >= a && idx < b) return true;
  return false;
}

/** `<head>…</head>` 的区间；没有 head ⇒ null。 */
function headRange(html) {
  const m = /<head\b[^>]*>/i.exec(html);
  if (!m) return null;
  const start = m.index + m[0].length;
  const close = /<\/head\s*>/i.exec(html.slice(start));
  if (!close) return null;
  return [start, start + close.index];
}

/** 取一个标签的原始属性串。 */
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
 * 取一个页面里全部带 `http-equiv` 的 meta 标签。
 *
 * 返回 [{ equiv, content, inHead }]：
 *   · equiv   —— `http-equiv` 的值（未做大小写处理，判定时再归一）
 *   · content —— `content` 的值（去掉首尾空白）
 *   · inHead  —— 是否落在 `<head>` 区间内
 */
function scanHttpEquivMetas(html) {
  const out = [];
  const skip = ignoredRanges(html);
  const head = headRange(html);
  const re = /<meta\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (inRanges(m.index, skip)) continue;
    const attrs = parseAttrs(m[0]);
    if (!("http-equiv" in attrs)) continue;
    const inHead = head ? m.index >= head[0] && m.index < head[1] : false;
    out.push({
      equiv: String(attrs["http-equiv"]).trim(),
      content: String(attrs.content === undefined ? "" : attrs.content).trim(),
      inHead,
    });
  }
  return { metas: out, hasHead: !!head };
}

/** 产物里的 HTML 文件（跳过 macOS 资源叉 `._*`）。 */
function htmlFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith("._")) continue;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.name.endsWith(".html")) out.push(abs);
    }
  })(dir);
  return out.sort();
}

/* ---------------------------------------------------------------------------
 * 三、判据 SEC1 / SEC2：两条头必须由 meta 声明
 * ------------------------------------------------------------------------- */

/**
 * 一条头在某个页面上的落地情况。
 * 返回 { inHead: [...], outside: [...] }。
 */
function occurrences(metas, equiv) {
  const want = equiv.toLowerCase();
  const inHead = [];
  const outside = [];
  for (const m of metas) {
    if (m.equiv.toLowerCase() !== want) continue;
    (m.inHead ? inHead : outside).push(m);
  }
  return { inHead, outside };
}

/** SEC1 / SEC2 共用的判定体（两者的期望值来自同一张表）。 */
function checkRequiredMeta(label, equiv, expected, on) {
  if (!on) return;
  for (const page of pages) {
    const where = page.rel;
    const { inHead, outside } = occurrences(page.metas, equiv);
    if (inHead.length === 0) {
      /* ⚠️ 「声明了但落在 head 之外」是 **SEC5** 的活（浏览器会静默忽略）——
         这里**不重复报**，否则同一条事实会有两条红因（自测的红因归属纯净性会判红）。
         只有「整页压根没声明这条」才是本判据的事。 */
      if (outside.length > 0) continue;
      bad(
        `${label} ${where} 的 <head> 里没有 ${equiv} 这条 meta —— ` +
          "本站是静态站（GitHub Pages 不读 `_headers`），**响应头只能靠 meta 声明**，" +
          `而这一条没声明 ⇒ ${expected} 这条保护不生效。`
      );
      continue;
    }
    if (inHead.length > 1) {
      bad(
        `${label} ${where} 的 <head> 里有 ${inHead.length} 条 ${equiv} meta —— ` +
          "重复声明会被浏览器的「取第一条」规则变成「哪一条生效取决于解析顺序」，" +
          "这种形状不该留在产物里。"
      );
      continue;
    }
    const got = inHead[0].content;
    if (got.toLowerCase() !== expected) {
      bad(
        `${label} ${where} 的 ${equiv} meta 的 content 是「${got}」，期望逐字等于「${expected}」—— ` +
          "值被改弱或改强都算不通过（浏览器对多 token 的值怎么处理不是本仓能确定的）。"
      );
    }
  }
}

/* ---------------------------------------------------------------------------
 * 四、主流程
 * ------------------------------------------------------------------------- */

if (!fs.existsSync(SITE)) {
  console.error("站内安全响应头门禁未通过：\n");
  console.error(`  ✗ SEC4 产物目录 ${SITE} 不存在 —— 门禁没有落到任何东西上。`);
  console.error("    多半是构建还没跑（这个门禁要读产物）。");
  process.exit(1);
}

const files = htmlFiles(SITE);
const pages = files.map((abs) => {
  const html = fs.readFileSync(abs, "utf8");
  const { metas, hasHead } = scanHttpEquivMetas(html);
  return { abs, rel: "/" + path.relative(SITE, abs).split(path.sep).join("/"), metas, hasHead };
});

/* ---------- SEC1 / SEC2 ---------- */
checkRequiredMeta("SEC1", "X-Content-Type-Options", "nosniff", SEC1_ON);
checkRequiredMeta("SEC2", "Referrer-Policy", "strict-origin-when-cross-origin", SEC2_ON);

/* ---------- SEC3：http-equiv 白名单 ---------- */
if (SEC3_ON) {
  for (const page of pages) {
    for (const m of page.metas) {
      const key = m.equiv.toLowerCase();
      if (ALLOWED_HTTP_EQUIV.has(key)) continue;
      bad(
        `SEC3 ${page.rel} 出现白名单外的 http-equiv「${m.equiv}」—— ` +
          `本站只允许 ${[...ALLOWED_HTTP_EQUIV].join(" / ")}；` +
          "多出来的这条要么是没用（删掉），要么是**改变了浏览器行为**" +
          "（例如 refresh 是跳转面、set-cookie 不该出现在静态产物里）⇒ 要加必须先改门禁这一处白名单。"
      );
    }
  }
}

/* ---------- SEC4：覆盖度自证 + 门禁自己没被卸掉 ---------- */
if (SEC4_ON) {
  const metaCount = pages.reduce((n, p) => n + p.metas.length, 0);
  if (pages.length === 0) {
    bad(
      `SEC4 产物目录 ${SITE} 里一个 HTML 页面都没扫到 —— 门禁没有落到任何东西上，` +
        "「没报错」和「没问题」长得一模一样。"
    );
  }
  if (metaCount === 0) {
    bad("SEC4 产物里一条 http-equiv meta 都没扫到 —— 门禁没有比对过任何东西。");
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(PKG, "utf8"));
    const build = String((pkg.scripts && pkg.scripts.build) || "");
    if (!/check:security-headers/.test(build) && !require("./lib/gate-wired.cjs").isWiredViaRunner(build, path.basename(__filename))) {
      bad(
        "SEC4 package.json 的 build 链里没有 check:security-headers —— 门禁被卸掉了" +
          "（不跑的门禁不会报错，build 照样 exit 0）。"
      );
    }
  } catch (e) {
    bad(`SEC4 读不到 package.json（${PKG}）：${e.message}`);
  }
}

/* ---------- SEC5：这些 meta 必须落在 <head> 里 ---------- */
if (SEC5_ON) {
  for (const page of pages) {
    if (!page.hasHead) {
      bad(
        `SEC5 ${page.rel} 没有 <head> —— <meta http-equiv> 只在 head 里生效，` +
          "没有 head 的页面拿不到任何 meta 声明的头。"
      );
      continue;
    }
    for (const m of page.metas) {
      if (m.inHead) continue;
      bad(
        `SEC5 ${page.rel} 的 ${m.equiv} meta 落在 <head> 之外 —— ` +
          "浏览器会**静默忽略** body 里的 http-equiv meta ⇒ 这条头看着在、其实不生效" +
          "（本门禁存在的理由就是消灭这一族）。"
      );
    }
  }
}

/* ---------- SEC6：「meta 设不了的那几条」不许被悄悄清空 ---------- */
let reminder = META_UNSETTABLE;
if (process.env.SEC_REMINDER_OVERRIDE !== undefined) {
  try {
    const parsed = JSON.parse(process.env.SEC_REMINDER_OVERRIDE);
    reminder = Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    reminder = [];
  }
}
if (SEC6_ON) {
  if (!Array.isArray(reminder) || reminder.length === 0) {
    bad(
      "SEC6 「meta 设不了、只能靠边缘网关」的那份清单是空的 —— " +
        "「我们明确知道没做什么」这件事不许从代码里消失。" +
        "（这一条对应待拍板 57：要不要给域名套 Cloudflare 以加自定义安全响应头。）"
    );
  } else {
    for (const must of ["X-Frame-Options", "Permissions-Policy", "Content-Security-Policy"]) {
      if (!reminder.some((x) => String(x).toLowerCase() === must.toLowerCase())) {
        bad(
          `SEC6 那份清单里没有点名 ${must} —— 这一条是**本站明确没有**的那几条之一，` +
            "漏掉它就等于把「没做」这件事从记录里抹掉了。"
        );
      }
    }
  }
}

/* ---------- 汇总 ---------- */
if (problems.length) {
  console.error("站内安全响应头门禁未通过：\n");
  problems.forEach((p) => console.error(`  ✗ ${p}`));
  console.error("");
  process.exit(1);
}

const totalMetas = pages.reduce((n, p) => n + p.metas.length, 0);
console.log(
  `站内安全响应头门禁通过：扫了 ${pages.length} 个 HTML 页面、${totalMetas} 条 http-equiv meta；` +
    `每个页面的 <head> 里都有 ${Object.keys(REQUIRED_META).join(" 与 ")}。`
);
console.log(
  `  ⚠️ 明确**没有**加、且 meta 也加不了的那几条（属待拍板 57，本轮不代拍）：` +
    `${reminder.join(" / ")}`
);
