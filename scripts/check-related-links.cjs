#!/usr/bin/env node
/**
 * 门禁 RL1–RL7：「站内笔记 ↔ 正式论文」这条互链必须**对得上**。
 *
 * 为什么要有这个门禁（一次具体的实测，不是假想）：
 *   本站有一篇已发表论文（JGR: Atmospheres, 2026，TRMM 的分阶段闪电—结构关系），
 *   另有一篇讲**同一件事**的通俗技术笔记。两者此前**互不相识**：
 *     · 笔记正文里没有任何一条指向论文页的链接 ⇒ 读者读完笔记无法溯源；
 *     · 论文页上也没有任何入口指向那篇笔记 ⇒ 从 Google 落到论文页的读者
 *       （尤其是编辑、同行、非本领域读者）拿不到更长的通俗版；
 *       本站**没有站内搜索**，读者只能靠顶栏一个个点过去。
 *   ⇒ 对一个学术主页，这是实打实的一格：**同一份工作的两种写法彼此失联**。
 *
 *   修法不是「在两个地方各写一条链接」（那正是「两处走样」的来源），而是
 *   **只留一处声明**：文章 front matter 里写 `relatedPaper: <pubKey>`，
 *   论文页那侧从集合里按这个键**派生**。真源只有一份。
 *
 *   但「真源只有一份」不等于「两边一定对得上」—— 这正是本仓反复吃亏的那一族
 *   （「看起来在、其实不生效」）：模板改坏、键名拼错、有人手改了一侧，
 *   都不会有任何报错。所以要有门禁，而且要**从源与产物两头对账**：
 *   只看产物是不够的 —— 键名拼错时 `pubByKey` 取不到，模板**静默不渲染**
 *   （不是报错），只看产物的话，「声明了却什么都没渲染」会被当成「没关系」。
 *
 * 判据：
 *   RL1 **键必须真实存在** —— front matter 里写的 `relatedPaper`、
 *      产物里两块 `data-related-paper` 属性上的键，都必须是
 *      `src/_data/site.js` 的 `publications` 里**真实存在**的 key。
 *      拼错 ⇒ `pubByKey` 取不到 ⇒ 那一栏**静默不渲染** ⇒ 读者那边少一条互链，
 *      而**没有任何报错**。这条判据把那种「静默失效」变成一条可读的红。
 *   RL2 **声明与产物必须对上（逐篇双向）** —— 每篇文章的
 *      「front matter 声明的键」必须与「产物上渲染出来的键」**逐字相同**
 *      （都没有也算对上）；反过来，产物上渲染出关联块、源里却没有声明 ⇒ 判红
 *      （那是有人手改了一侧，或者产物是旧的）。
 *   RL3 **双向对称** —— 笔记页链到论文页，论文页就必须链回那篇笔记；
 *      反之亦然。**单边**就是失联（读者能走过去、却回不来，或反之）。
 *      这条判据是按**产物里真实的链接**比对的，不是按 key 猜的。
 *   RL4 **链接必须可达** —— 关联块里的每一个站内 href 都必须落到**真实存在**
 *      的产物文件上（slug 写错 ⇒ 404，而 404 页本身不会告诉你它错了）。
 *   RL5 **覆盖度自证 + 门禁自己没被卸掉** —— 源里至少有一条声明、产物里至少
 *      有一对互链（否则这套机制是空转的，「一条关系都没有」会全绿）；
 *      且 package.json 的 build 链里必须真的有本门禁。
 *   RL6 **链接文字必须写清它指向什么** —— 关联块里的**可见文本**必须出现
 *      目标那一篇的标题（笔记页出现论文标题、论文页出现笔记标题）。
 *      为什么：读者点之前就该知道那是哪一篇；一句「点这里」等于让读者
 *      点进去看一眼再决定要不要留下 ⇒ 这一格是读者直接感知的。
 *   RL7 **扫描器自证** —— 合成 HTML 片段走**同一条**扫描路径：
 *      扫描器必须抽出正确的键与链接（合成片段刻意用**单引号**写属性 ——
 *      只认双引号的扫描器会在真实模板换写法时静默失灵）。
 *      再加合成关系模型走**同一条**判定路径（对称判绿、单边判红…）。
 *      任何一条不成立 ⇒ 判红 —— 一条**永远不会红**的判据给出
 *      「看起来很确定的绿」，比没有判据更坏。
 *
 * ⚠️ 诚实边界（写清楚才算数）：
 *   · 这道门禁判的是**结构**（键存在、声明与产物对上、双向对称、链接可达、
 *     链接文字说清指向），**不判语义**：「这篇笔记与这篇论文是不是真的在讲
 *     同一件事」是**人的判断**，门禁判不了 ⇒ 语义由作者负责。
 *   · 门禁**自带**扫描器，**不 import** 构造层的解析函数 ——
 *     用被检查方自己的函数判自己，判据就没有独立性。
 *   · 判定逻辑写成**纯函数**（吃一个"关系模型"），RL7 才能拿合成模型
 *     走同一条路径 —— 这不是为了好看，是因为「自证」必须真的自证。
 *
 * 环境变量：
 *   SITE_DIR —— 覆盖产物目录（默认 _site）
 *   SRC_DIR  —— 覆盖源码目录（默认 src）
 *   PKG_PATH —— 覆盖 package.json 路径（默认仓库根的 package.json）
 *   RL1_ON … RL7_ON —— **判据开关**（设成 "0" 即关掉那一条判据）。
 *     这几个开关**只为自测的「判据级负对照」存在**（scripts/test-related-links.cjs
 *     用它们证明「红因确实来自这一条判据」）：正常运行时全部开着，
 *     写错环境变量名不会让门禁变弱 —— 因为常量默认就是 true。
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(ROOT, "_site");
const SRC = process.env.SRC_DIR ? path.resolve(process.env.SRC_DIR) : path.join(ROOT, "src");
const PKG = process.env.PKG_PATH ? path.resolve(process.env.PKG_PATH) : path.join(ROOT, "package.json");
const SITE_DATA = path.join(SRC, "_data", "site.js");
const BLOG_DIR = path.join(SRC, "content", "blog");

/* ---------- 判据开关（只为自测的「判据级负对照」存在，默认恒为 true）---------- */
const RL1_ON = process.env.RL1_ON !== "0";
const RL2_ON = process.env.RL2_ON !== "0";
const RL3_ON = process.env.RL3_ON !== "0";
const RL4_ON = process.env.RL4_ON !== "0";
const RL5_ON = process.env.RL5_ON !== "0";
const RL6_ON = process.env.RL6_ON !== "0";
const RL7_ON = process.env.RL7_ON !== "0";

const problems = [];
/** 记一条判红。id 是判据编号（RL*）—— 自测靠它断言「红因归属纯净」。 */
function fail(id, msg) {
  problems.push({ id, msg });
}

/* ==========================================================================
 * 1. 关系模型
 * --------------------------------------------------------------------------
 * 模型长这样（源与产物各出一半，判定只吃这个模型）：
 *   {
 *     pubKeys: Set<string>,                 // site.publications 里真实的 key
 *     pubSlugByKey: Map<key, slug>,         // key → 论文页 URL 段
 *     sourceBySlug: Map<slug, {key, title}>,  // 文章 front matter 的声明与标题
 *     blogPages: Map<slug, {key, targets}>, // 产物：笔记页上的关联块
 *     paperPages: Map<slug, {key, targets}>,// 产物：论文页上的关联块
 *     existingPaths: Set<string>,           // 产物里真实存在的站点路径
 *   }
 * ======================================================================== */

/** 递归列出产物里的 HTML 文件（相对站点根）。 */
function htmlFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) htmlFiles(full, base, out);
    else if (e.name.endsWith(".html")) out.push(path.relative(base, full));
  }
  return out;
}

/** 产物文件的相对路径 → 站点路径（`blog/x/index.html` → `/blog/x/`）。 */
function sitePathOf(rel) {
  const p = rel.split(path.sep).join("/");
  if (p.endsWith("/index.html")) return "/" + p.slice(0, -"index.html".length);
  return "/" + p;
}

/** 站点路径 → 产物文件是否存在（用于 RL4）。 */
function productFileExists(sitePath) {
  const clean = sitePath.replace(/^\/+/, "");
  const cand = path.join(SITE, clean);
  if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return true;
  if (fs.existsSync(path.join(cand, "index.html"))) return true;
  return false;
}

/**
 * 把一个 href 解析成站点路径（相对当前页的 URL）。
 * 只处理站内相对路径；站外 / 锚点 / 查询串原样返回（由 isSitePath 过滤）。
 */
function resolveHref(pagePath, href) {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return href;
  const [rawPath, ...rest] = href.split("#");
  const query = rawPath.includes("?") ? rawPath.slice(rawPath.indexOf("?")) : "";
  const clean = rawPath.split("?")[0];
  if (!clean) return href;
  if (clean.startsWith("/")) {
    // 根绝对：直接当作站点路径
    return query ? clean + query : clean;
  }
  const base = pagePath.endsWith("/") ? pagePath : pagePath + "/";
  const segs = base.split("/").filter(Boolean);
  /* ⚠️ 只有**文件式**页面路径才要 pop 掉最后一段（那是文件名 index.html）。
   * 本站所有页面路径都是**目录式**（sitePathOf 总是产出以 "/" 结尾的
   * "/blog/<slug>/"）⇒ 它**没有**文件名段 ⇒ 再 pop 一下就等于
   * 「凭空少算一层」⇒ ".." 的层数与页面实际深度对不上。
   * （这个洞在本站当前的链接形态下没被顶出来：页面在两层深、href 也正好
   *   往上走两层，两处错误互相抵消 ⇒ 看起来一直是对的。换个深度的页面
   *   就会算错。所以这里按「有没有文件名段」来判断，而不是无条件 pop。） */
  if (!pagePath.endsWith("/")) segs.pop();
  for (const part of clean.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") segs.pop();
    else segs.push(part);
  }
  const joined = "/" + segs.join("/");
  /* 保留 href 自带的末尾斜杠（本站是目录式 URL，"/blog/x/" 与 "/blog/x"
   * 指向同一页，但产物里现有路径集合用的是带斜杠的形态 ⇒ 解析结果必须
   * 与它一致，否则「同一条链接」会被判成「文件不存在」）。
   * ⚠️ 早先这里写的是一个**恒真的三元式**（两个分支返回同一个值）⇒
   *    末尾斜杠被静默丢掉 ⇒ 后面所有按路径做的比对全部对不上。 */
  const withSlash = clean.endsWith("/") && !joined.endsWith("/") ? joined + "/" : joined;
  return query ? withSlash + query : withSlash;
}

/**
 * 站点路径的等价比较：**末尾斜杠可有可无**。
 * 「/blog/x/」与「/blog/x」是同一页（本站是目录式 URL）⇒ 比对时必须
 * 先归一化，否则「作者少写一个斜杠」会被判成「链接指向的文件不存在」。
 */
function normPath(p) {
  return typeof p === "string" ? p.replace(/\/+$/, "") : p;
}

/** list（数组或 Set）里有没有与 p 等价的站点路径。 */
function hasPath(list, p) {
  const n = normPath(p);
  if (list instanceof Set) {
    for (const x of list) if (normPath(x) === n) return true;
    return false;
  }
  return list.some((x) => normPath(x) === n);
}

/** 一个 href 解析出来之后是不是「站内路径」（能当路由看待）。 */
function isSitePath(p) {
  return typeof p === "string" && p.startsWith("/") && !p.includes("?") && !p.includes("#");
}

/**
 * 从一页 HTML 里取出所有 `data-related-paper` 关联块。
 * 返回 [{key, targets: [解析后的站点路径], text: 可见文本}]
 *
 * 做法（自带扫描器，不依赖任何外部解析库）：
 *   ① 用正则找 `data-related-paper="…"`（**单双引号都认** ——
 *      只认一种写法的扫描器，在模板换写法时会静默失灵）；
 *   ② 从属性位置往后找该元素的结束标签（`</aside>` 或 `</section>` ——
 *      两种关联块分别是这两者）；
 *   ③ 取中间那段当块内容，抽其中的 href，并算出可见文本（给 RL6 用）。
 */
function extractRelatedBlocks(html, pagePath) {
  const out = [];
  const re = /data-related-paper\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const key = m[1] !== undefined ? m[1] : m[2];
    const after = html.indexOf(">", m.index);
    if (after < 0) continue;
    const rest = html.slice(after + 1);
    const endAside = rest.indexOf("</aside>");
    const endSection = rest.indexOf("</section>");
    let end = -1;
    if (endAside >= 0 && (endSection < 0 || endAside < endSection)) end = endAside;
    else if (endSection >= 0) end = endSection;
    const inner = end < 0 ? rest : rest.slice(0, end);
    const targets = [];
    for (const h of inner.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const raw = h[1] !== undefined ? h[1] : h[2];
      const resolved = resolveHref(pagePath, raw);
      if (isSitePath(resolved)) targets.push(resolved);
    }
    out.push({ key, targets, text: visibleText(inner) });
    if (end >= 0) {
      // 跳过这一块，避免块内其它属性被重复匹配
      re.lastIndex = after + 1 + end;
    }
  }
  return out;
}

/** HTML 片段 → 可见文本（剥标签 + 解基本实体）。 */
function visibleText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** 读一篇文章 front matter 里的 relatedPaper 与 title（没有就是 null）。 */
function readFrontMatter(srcFile) {
  const raw = fs.readFileSync(srcFile, "utf8");
  const empty = { declared: null, title: null };
  if (!raw.startsWith("---")) return empty;
  const end = raw.indexOf("\n---", 3);
  if (end < 0) return empty;
  const fm = raw.slice(3, end);
  const pick = (name) => {
    const m = fm.match(new RegExp(`^${name}\\s*:\\s*(.+)$`, "m"));
    if (!m) return null;
    let v = m[1].trim();
    const quoted = /^"(.*)"$/.exec(v) || /^'(.*)'$/.exec(v);
    if (quoted) return quoted[1];
    return v.replace(/\s+#.*$/, "").trim() || null;
  };
  return { declared: pick("relatedPaper"), title: pick("title") };
}

/** 采集源侧的声明：slug → {key, title}。 */
function collectSource() {
  const map = new Map();
  if (!fs.existsSync(BLOG_DIR)) return map;
  for (const e of fs.readdirSync(BLOG_DIR, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const f = path.join(BLOG_DIR, e.name, "index.md");
    if (!fs.existsSync(f)) continue;
    const fm = readFrontMatter(f);
    map.set(e.name, { key: fm.declared, title: fm.title });
  }
  return map;
}

/** 采集产物侧的关联块。 */
function collectProduct() {
  const blogPages = new Map();
  const paperPages = new Map();
  if (!fs.existsSync(SITE)) return { blogPages, paperPages };
  for (const rel of htmlFiles(SITE)) {
    const pagePath = sitePathOf(rel);
    const mBlog = /^\/blog\/([^/]+)\/?$/.exec(pagePath);
    const mPaper = /^\/papers\/([^/]+)\/?$/.exec(pagePath);
    if (!mBlog && !mPaper) continue;
    const html = fs.readFileSync(path.join(SITE, rel), "utf8");
    const blocks = extractRelatedBlocks(html, pagePath);
    if (!blocks.length) continue;
    const slug = (mBlog || mPaper)[1];
    const rec = {
      key: blocks[0].key,
      targets: blocks[0].targets,
      text: blocks[0].text,
      extra: blocks.length - 1,
    };
    if (mBlog) blogPages.set(slug, rec);
    else paperPages.set(slug, rec);
  }
  return { blogPages, paperPages };
}

/** 采集论文数据（key → slug / title）。 */
function collectPublications() {
  const pubKeys = new Set();
  const pubSlugByKey = new Map();
  const pubTitleByKey = new Map();
  let pubs = [];
  try {
    pubs = require(SITE_DATA).publications || [];
  } catch (e) {
    return { pubKeys, pubSlugByKey, pubTitleByKey, error: e.message };
  }
  for (const p of pubs) {
    if (!p || !p.key) continue;
    pubKeys.add(p.key);
    if (p.slug) pubSlugByKey.set(p.key, p.slug);
    if (p.title) pubTitleByKey.set(p.key, p.title);
  }
  return { pubKeys, pubSlugByKey, pubTitleByKey, error: null };
}

/* ==========================================================================
 * 2. 判定（纯函数：吃模型吐问题列表）
 * ======================================================================== */

/**
 * 判定一个关系模型。
 * 返回 [{id, msg}] —— 空数组 = 绿。
 * 开关（RL*_ON）在这里生效，判据级负对照可以把某一条**单独**摘掉。
 */
function judge(model) {
  const out = [];
  const add = (id, msg) => out.push({ id, msg });
  const {
    pubKeys,
    pubSlugByKey,
    pubTitleByKey,
    sourceBySlug,
    blogPages,
    paperPages,
    existingPaths,
  } = model;

  /* ---- RL1：键必须真实存在 ---- */
  if (RL1_ON) {
    for (const [slug, rec] of sourceBySlug) {
      const key = rec.key;
      if (!key) continue;
      if (!pubKeys.has(key)) {
        add(
          "RL1",
          `笔记《${slug}》声明的 relatedPaper「${key}」在 site.publications 里**不存在** —— ` +
            `拼错键名 ⇒ pubByKey 取不到 ⇒ 那一栏**静默不渲染**（不报错）` +
            `⇒ 读者那边就少了一条通往论文页的路。真实存在的 key：` +
            `${pubKeys.size ? [...pubKeys].join("、") : "（一个都没有）"}。`
        );
      }
    }
    for (const [slug, rec] of blogPages) {
      if (rec.key && !pubKeys.has(rec.key)) {
        add(
          "RL1",
          `产物上笔记页 /blog/${slug}/ 的关联块用了键「${rec.key}」，` +
            `但它不在 site.publications 里 —— 键拼错了。`
        );
      }
    }
    for (const [slug, rec] of paperPages) {
      if (rec.key && !pubKeys.has(rec.key)) {
        add(
          "RL1",
          `产物上论文页 /papers/${slug}/ 的关联块用了键「${rec.key}」，` +
            `但它不在 site.publications 里 —— 键拼错了。`
        );
      }
    }
  }

  /* ---- RL2：声明与产物必须对上（逐篇双向）---- */
  if (RL2_ON) {
    for (const [slug, rec] of sourceBySlug) {
      const declared = rec.key;
      const prod = blogPages.get(slug);
      const rendered = prod ? prod.key : null;
      if ((declared || null) !== (rendered || null)) {
        add(
          "RL2",
          `笔记《${slug}》的声明与产物对不上：源里` +
            `${declared ? `声明了 relatedPaper: ${declared}` : "**没有**声明 relatedPaper"}，` +
            `产物上${rendered ? `渲染出了关联块（键 ${rendered}）` : "**没有**关联块"}。` +
            `两边必须逐字相同。`
        );
      }
    }
    for (const slug of blogPages.keys()) {
      if (!sourceBySlug.has(slug)) {
        add(
          "RL2",
          `产物上有笔记页 /blog/${slug}/ 带关联块，但 src/content/blog/ 下**没有**对应的文章 —— ` +
            `要么产物是旧的，要么有人手改了一侧。`
        );
      }
    }
    for (const [slug, rec] of paperPages) {
      if (rec.extra > 0) {
        add(
          "RL2",
          `论文页 /papers/${slug}/ 上有 ${rec.extra + 1} 个关联块 —— 一页只该有一个` +
            `（同一个键），多个说明渲染逻辑走样了。`
        );
      }
    }
  }

  /* ---- RL3：双向对称 ---- */
  if (RL3_ON) {
    /* 笔记页 → 论文页 */
    for (const [slug, rec] of blogPages) {
      if (!rec.targets.length) {
        add(
          "RL3",
          `笔记页 /blog/${slug}/ 的关联块里**一个站内链接都没有** —— ` +
            `读者走不过去（那一栏等于白渲染）。`
        );
        continue;
      }
      for (const t of rec.targets) {
        const m = /^\/papers\/([^/]+)\/?$/.exec(t);
        if (!m) {
          add(
            "RL3",
            `笔记页 /blog/${slug}/ 的关联块里有一条链接指向「${t}」—— ` +
              `它必须指向一篇论文页（/papers/<slug>/）。`
          );
          continue;
        }
        const paperSlug = m[1];
        const back = paperPages.get(paperSlug);
        if (!back) {
          add(
            "RL3",
            `笔记页 /blog/${slug}/ 链到论文页 ${t}，但那一页上**没有**关联块 —— ` +
              `单向可达：读者能走过去，却回不来（或那边根本没渲染）。`
          );
          continue;
        }
        if (!hasPath(back.targets, `/blog/${slug}/`)) {
          add(
            "RL3",
            `笔记页 /blog/${slug}/ 链到论文页 ${t}，但那一页的关联块里**没有**链回 ` +
              `/blog/${slug}/ —— 单向可达：读者能走过去，却回不来。`
          );
        }
      }
    }
    /* 论文页 → 笔记页 */
    for (const [slug, rec] of paperPages) {
      for (const t of rec.targets) {
        const m = /^\/blog\/([^/]+)\/?$/.exec(t);
        if (!m) {
          add(
            "RL3",
            `论文页 /papers/${slug}/ 的关联块里有一条链接指向「${t}」—— ` +
              `它必须指向一篇站内笔记（/blog/<slug>/）。`
          );
          continue;
        }
        const blogSlug = m[1];
        const back = blogPages.get(blogSlug);
        if (!back) {
          add(
            "RL3",
            `论文页 /papers/${slug}/ 列出了笔记 /blog/${blogSlug}/，但那一页上**没有**关联块 —— ` +
              `单向可达。`
          );
          continue;
        }
        if (!hasPath(back.targets, `/papers/${slug}/`)) {
          add(
            "RL3",
            `论文页 /papers/${slug}/ 列出了笔记 /blog/${blogSlug}/，但那一页**没有**链回 ` +
              `/papers/${slug}/ —— 单向可达。`
          );
        }
      }
    }
    /* 键与页面必须对得上：论文页 /papers/<slug>/ 的键必须是那一篇论文的键 */
    for (const [slug, rec] of paperPages) {
      if (!rec.key) continue;
      const expected = pubSlugByKey.get(rec.key);
      if (expected && expected !== slug) {
        add(
          "RL3",
          `论文页 /papers/${slug}/ 的关联块用的键是「${rec.key}」，` +
            `而那个键对应的论文页 URL 段是「${expected}」—— 键与页面错位了。`
        );
      }
    }
  }

  /* ---- RL4：链接必须可达 ---- */
  if (RL4_ON) {
    for (const [kind, pages] of [["笔记页", blogPages], ["论文页", paperPages]]) {
      for (const [slug, rec] of pages) {
        for (const t of rec.targets) {
          if (!hasPath(existingPaths, t)) {
            add(
              "RL4",
              `${kind} ${kind === "笔记页" ? `/blog/${slug}/` : `/papers/${slug}/`} ` +
                `的关联块里有一条链接指向「${t}」，但产物里**没有**这个文件 —— ` +
                `读者点过去就是 404，而 404 页本身不会告诉他是哪一条链接坏了。`
            );
          }
        }
      }
    }
  }

  /* ---- RL5：覆盖度自证 ---- */
  if (RL5_ON) {
    const declared = [...sourceBySlug.values()].filter((r) => r.key).length;
    /* ⚠️ 产物侧的链接要**两侧一起数** —— 只数笔记页那一侧的话，
     * 「笔记页的关联块整块没了」这一档会误判成「机制空转」：
     * 那一档里论文页**仍然**链着那篇笔记（机制还在工作，只是那一侧断了），
     * 于是笔记页侧计数为 0 ⇒ RL5 跟着红 ⇒ 红因集合多出一条不属于这一档的判据。
     * 「机制空转」的准确含义是**两侧都一条关联链接都没有**。 */
    const productLinks =
      [...blogPages.values()].reduce((n, r) => n + r.targets.length, 0) +
      [...paperPages.values()].reduce((n, r) => n + r.targets.length, 0);
    if (declared === 0) {
      add(
        "RL5",
        `源里一条 relatedPaper 声明都没有 —— 这套互链机制是**空转**的` +
          `（「一条关系都没有」会全绿，那不是「没问题」，是「没接上」）。`
      );
    }
    if (productLinks === 0) {
      add(
        "RL5",
        `产物里一条关联链接都没有检出（笔记页与论文页两侧都是空的）—— ` +
          `门禁没有真的在检查东西（防「模板不再渲染，于是判据全空」）。`
      );
    }
    /* 门禁自己没被卸掉：build 链里必须有本门禁。
       ⚠️ 这一条也归 RL5：摘掉 RL5 时它必须一起消失（否则负对照里会留下
          一条判据的红因，「红因归属纯净」就断了）。
       ⚠️ **判 typeof 而不是判 !== null** —— 这个字段有三态：
          字符串 ＝ 真读到了 build 链（要查）；
          null    ＝ package.json 读不到（上面 catch 里已经直接 fail 过 RL5，
                    这里不该再报一次）；
          undefined ＝ **合成模型**（RL7 自证用的那种）—— 它压根没有
                    package.json 这个概念。
          早先写的是 `!== null`，而 `undefined !== null` 是 true ⇒ 合成模型
          一进这条分支就 `undefined.includes(...)` ⇒ **整个门禁崩掉**
          （TypeError 直接终止进程，连红因都吐不出来）。 */
    if (typeof model.buildChain === "string" && !model.buildChain.includes("check:related-links") && !require("./lib/gate-wired.cjs").isWiredViaRunner(model.buildChain, path.basename(__filename))) {
      add(
        "RL5",
        `package.json 的 build 链里**没有** check:related-links —— ` +
          `这道门禁已经被人从链上摘掉了（不跑的门禁不会报错，build 照样绿）。`
      );
    }
  }

  /* ---- RL6：链接文字必须写清它指向什么 ---- */
  if (RL6_ON) {
    for (const [slug, rec] of blogPages) {
      if (!rec.key) continue;
      const title = pubTitleByKey.get(rec.key);
      if (!title) continue;
      if (!rec.text || rec.text.indexOf(title) === -1) {
        add(
          "RL6",
          `笔记页 /blog/${slug}/ 的关联块里**看不到那篇论文的标题**（应当出现「${title}」）—— ` +
            `读者点之前就该知道那是哪一篇；一句「点这里」等于让读者点进去看一眼再决定` +
            `要不要留下。`
        );
      }
    }
    for (const [slug, rec] of paperPages) {
      for (const t of rec.targets) {
        const m = /^\/blog\/([^/]+)\/?$/.exec(t);
        if (!m) continue;
        const src = sourceBySlug.get(m[1]);
        const title = src && src.title;
        if (!title) continue;
        if (!rec.text || rec.text.indexOf(title) === -1) {
          add(
            "RL6",
            `论文页 /papers/${slug}/ 的关联块里**看不到那篇笔记的标题**（应当出现「${title}」）—— ` +
              `读者点之前就该知道那是哪一篇。`
          );
        }
      }
    }
  }

  return out;
}

/* ==========================================================================
 * 3. 跑起来
 * ======================================================================== */

const pubs = collectPublications();
if (pubs.error) {
  fail(
    "RL1",
    `读不到论文数据 ${path.relative(ROOT, SITE_DATA) || SITE_DATA}：${pubs.error} —— ` +
      `判据无从下手（键的真源在那份文件里）。`
  );
}

const model = {
  pubKeys: pubs.pubKeys,
  pubSlugByKey: pubs.pubSlugByKey,
  pubTitleByKey: pubs.pubTitleByKey,
  sourceBySlug: collectSource(),
  blogPages: new Map(),
  paperPages: new Map(),
  existingPaths: new Set(),
  buildChain: null,
};
{
  const prod = collectProduct();
  model.blogPages = prod.blogPages;
  model.paperPages = prod.paperPages;
  if (fs.existsSync(SITE)) {
    for (const rel of htmlFiles(SITE)) model.existingPaths.add(sitePathOf(rel));
  }
  try {
    model.buildChain = JSON.parse(fs.readFileSync(PKG, "utf8")).scripts?.build || "";
  } catch (e) {
    model.buildChain = null;
    fail("RL5", `读不到 package.json（${PKG}）：${e.message}`);
  }
}

const judged = judge(model);
for (const p of judged) fail(p.id, p.msg);

/* ---- RL7：扫描器自证 + 判定路径自证（合成样例走同一条路径）---- */
if (RL7_ON) {
  /* ---- 7a. 扫描器自证：合成 HTML 片段走**同一条**扫描路径 ----
     刻意用**单引号**写属性：只认双引号的扫描器，遇到模板换写法就静默失灵
     （「看不见」比「报错」更坏）。 */
  const SYNTH_HTML = [
    "<aside class=\"x\" data-related-paper='k-synth'>",
    "<a href='/papers/p-synth/'>Synthetic Paper Title</a>",
    "</aside>",
  ].join("");
  const synthBlocks = extractRelatedBlocks(SYNTH_HTML, "/blog/synth/");
  if (synthBlocks.length !== 1) {
    fail(
      "RL7",
      `扫描器自证失败：合成片段里应当抽出 **1** 个关联块，实际抽出 ${synthBlocks.length} 个 —— ` +
        `扫描器的块识别坏了（属性写法一变就看不见）。`
    );
  } else {
    const b = synthBlocks[0];
    if (b.key !== "k-synth") {
      fail(
        "RL7",
        `扫描器自证失败：合成片段的键抽成了「${b.key}」，应当是「k-synth」 —— ` +
          `扫描器的属性解析坏了。`
      );
    }
    if (b.targets.length !== 1 || b.targets[0] !== "/papers/p-synth/") {
      fail(
        "RL7",
        `扫描器自证失败：合成片段的链接抽成了 ${JSON.stringify(b.targets)}，` +
          `应当是 ["/papers/p-synth/"] —— 扫描器的链接解析坏了。`
      );
    }
    if (!b.text || b.text.indexOf("Synthetic Paper Title") === -1) {
      fail(
        "RL7",
        `扫描器自证失败：合成片段的可见文本抽成了「${b.text}」—— ` +
          `可见文本抽取坏了（RL6 靠它判「链接文字说清指向」）。`
      );
    }
  }

  /* ---- 7b. 判定路径自证：合成关系模型走**同一条**判定路径 ---- */
  const base = {
    pubKeys: new Set(["k1"]),
    pubSlugByKey: new Map([["k1", "p1"]]),
    pubTitleByKey: new Map([["k1", "Synth Paper Title"]]),
    sourceBySlug: new Map([["b1", { key: "k1", title: "Synth Note Title" }]]),
    blogPages: new Map([
      ["b1", { key: "k1", targets: ["/papers/p1/"], text: "Synth Paper Title", extra: 0 }],
    ]),
    paperPages: new Map([
      ["p1", { key: "k1", targets: ["/blog/b1/"], text: "Synth Note Title", extra: 0 }],
    ]),
    existingPaths: new Set(["/blog/b1/", "/papers/p1/"]),
  };
  const clone = (o) => ({
    pubKeys: new Set(o.pubKeys),
    pubSlugByKey: new Map(o.pubSlugByKey),
    pubTitleByKey: new Map(o.pubTitleByKey),
    sourceBySlug: new Map(
      [...o.sourceBySlug].map(([k, v]) => [k, { key: v.key, title: v.title }])
    ),
    blogPages: new Map(
      [...o.blogPages].map(([k, v]) => [
        k,
        { key: v.key, targets: [...v.targets], text: v.text, extra: v.extra },
      ])
    ),
    paperPages: new Map(
      [...o.paperPages].map(([k, v]) => [
        k,
        { key: v.key, targets: [...v.targets], text: v.text, extra: v.extra },
      ])
    ),
    existingPaths: new Set(o.existingPaths),
    /* 合成模型没有 package.json 这个概念 ⇒ null（=「不适用」），
       而不是让这个字段悄悄变成 undefined。 */
    buildChain: null,
  });
  const idsOf = (res) => [...new Set(res.map((r) => r.id))].sort().join(",");

  /* 对称的一对 ⇒ 全绿 */
  const ok = judge(clone(base));
  if (ok.length) {
    fail(
      "RL7",
      `判定路径自证失败：一对**对称**的互链被judge判成了红（${idsOf(ok)}）—— ` +
        `合成样例走的是同一条判定路径，说明这条路径本身有问题。`
    );
  }

  /* 单边（笔记页有、论文页没有回链）⇒ 必须报 RL3
     ⚠️ **只在 RL3 还开着时才断言** —— 自测的「判据级负对照」会把某一条
        判据**单独摘掉**再跑一遍；那时 RL3 本来就不会判红，
        若这里仍然断言「RL3 必须判红」⇒ 负对照档位里会冒出一条**假的 RL7 红**
        ⇒ 「红因归属纯净」就断了（负对照反而变成了失败项）。
        换句话说：这条自证断言的是「RL3 开着时它会红」，
        RL3 被摘掉时这个断言**不再适用**，必须跳过。 */
  if (RL3_ON) {
    const m = clone(base);
    m.paperPages.get("p1").targets = [];
    const res = judge(m);
    if (!res.some((r) => r.id === "RL3")) {
      fail("RL7", "判定路径自证失败：单边互链（论文页没链回笔记页）没有被 RL3 判红。");
    }
  }

  /* 键不存在 ⇒ 必须报 RL1（只在 RL1 还开着时才断言，见上） */
  if (RL1_ON) {
    const m = clone(base);
    m.sourceBySlug.get("b1").key = "k-nope";
    const res = judge(m);
    if (!res.some((r) => r.id === "RL1")) {
      fail("RL7", "判定路径自证失败：键不存在（relatedPaper 拼错）没有被 RL1 判红。");
    }
  }

  /* 链接落不到产物 ⇒ 必须报 RL4（只在 RL4 还开着时才断言，见上） */
  if (RL4_ON) {
    const m = clone(base);
    m.existingPaths.delete("/papers/p1/");
    const res = judge(m);
    if (!res.some((r) => r.id === "RL4")) {
      fail("RL7", "判定路径自证失败：链接指向不存在的产物没有被 RL4 判红。");
    }
  }

  /* 声明与产物不一致 ⇒ 必须报 RL2（只在 RL2 还开着时才断言，见上） */
  if (RL2_ON) {
    const m = clone(base);
    m.sourceBySlug.get("b1").key = null;
    const res = judge(m);
    if (!res.some((r) => r.id === "RL2")) {
      fail("RL7", "判定路径自证失败：源里声明与产物不一致没有被 RL2 判红。");
    }
  }

  /* 链接文字没写清指向 ⇒ 必须报 RL6（只在 RL6 还开着时才断言，见上） */
  if (RL6_ON) {
    const m = clone(base);
    m.blogPages.get("b1").text = "here";
    const res = judge(m);
    if (!res.some((r) => r.id === "RL6")) {
      fail("RL7", "判定路径自证失败：链接文字没写清指向没有被 RL6 判红。");
    }
  }
}

/* ---------------- 汇总 ---------------- */
if (problems.length) {
  console.error("站内笔记 ↔ 论文互链门禁未通过：\n");
  problems.forEach((p) => console.error(`  ✗ [${p.id}] ${p.msg}`));
  console.error("");
  console.error(
    `  判据出处：docs/IMPROVEMENT-LOG.md（2026-11-12 场次）· ` +
      `真源：文章 front matter 的 relatedPaper 字段。`
  );
  console.error("");
  process.exit(1);
}

const nBlog = model.blogPages.size;
const nPaper = model.paperPages.size;
const nDecl = [...model.sourceBySlug.values()].filter((r) => r && r.key).length;
console.log(
  `站内笔记 ↔ 论文互链门禁通过：${nDecl} 条声明 · ${nBlog} 个笔记页 · ${nPaper} 个论文页，` +
    `全部双向对称、链接可达（RL1–RL7）。`
);
console.log(
  `  · 真源只有一处：文章 front matter 的 relatedPaper；论文页那侧从集合里派生。`
);
