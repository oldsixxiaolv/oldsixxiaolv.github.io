#!/usr/bin/env node
/**
 * 门禁 CA1–CA10：站内**自己声明**的引文事实 ↔ 外部权威登记记录。
 *
 * 为什么要有这道门禁（2026-11-23 场次实测，不是假想）：
 *   本站对读者公开的 bibliographic facts（题名 / 刊名 / 卷期 / 文章号 / ISSN /
 *   出版日期 / 作者与 ORCID / PDF 直链 / 数据集登记）都写在**一个地方**：
 *   `src/_data/site.js` 的 `publications[]`。
 *   ⇒ 那些事实**从哪来**？答：**作者自己核对过的权威登记记录**
 *   （Crossref / DataCite）。site.js 里那些注释写着「取自 Crossref 登记的
 *   `published-online`」「DataCite 逐字核对」—— 也就是说，这些事实**本来就有
 *   一个外部权威来源**，而且作者**已经核对过至少十三轮**。
 *
 *   ⚠️ **但全仓没有任何一道门禁在核这件事**：
 *     · `scripts/check-citation-meta.cjs`（C1–C8）守的是「**投影走样**」——
 *       页面 / BibTeX / RIS / feed 四处出口与 site.js 是否一致；
 *     · 它自己在文件头写明了这个边界：「期望值取自 site.js，与被投影的模板
 *       **同源** ⇒ 本门禁能挡的是投影走样，**不是 site.js 本身写错**」；
 *     · `scripts/check-citation-cff.cjs` 守的是 CITATION.cff 与 site.js 一致；
 *     · 其余门禁守的更外围（JSON-LD 形状、DOI 可点、身份句柄……）。
 *   ⇒ 于是有一条**完整的空洞**：
 *     **site.js 里的引文事实若与权威登记记录不一致 ⇒ 全仓门禁全绿 ⇒
 *     站点照旧把错的卷期/页码/作者顺序发布到公网、喂给 Google Scholar、
 *     写进读者的 BibTeX 与 RIS。**
 *   而这些恰恰是**学术站点最不该错**的一类事实（错一个卷号，读者按它检索就查不到；
 *   错作者顺序，引用格式就是错的）。
 *   「今天恰好全对」与「被守着」不是一回事 —— 这一族缺陷本仓反复修过
 *   （D108 的注入面、D136 的凭据不发布，都是「今天恰好没有」被当成「被守着」）。
 *
 *   ⚠️ **本门禁不比「形状」**。形状那一族归 check-citation-meta：
 *   本门禁只问一件事：**站内声明的每一个引文事实，与权威登记记录是不是同一个**。
 *
 * 判据一览（编号用独立字母体系 CA*，与各字母族互不重名）：
 *   CA1 **覆盖度（双向）**：站内每条 publication 的 DOI 都必须在权威记录里有
 *      且**只有**一条对应记录；权威记录里不得有站内没有的**孤儿**；
 *      记录数不得为 0（空跑防护：「没报错」和「没问题」长得一模一样）。
 *   CA2 **题名与刊名**：title / journal / shortJournal 三项。
 *   CA3 **卷 / 期 / 页码 / 文章号**：volume / issue / pages / articleNumber。
 *   CA4 **ISSN 与出版方**：印刷版 ISSN / 电子版 ISSN / publisher。
 *   CA5 **日期**：published / publishedOnline / publishedPrint / received /
 *      accepted，**外加** year 与 month（它们是 published 的另两个副本）。
 *   CA6 **作者**：given / family / ORCID **逐条、按序**（作者顺序错也是错）。
 *   CA7 **PDF 直链**：citation_pdf_url 用的那条 VOR PDF 直链。
 *   CA8 **数据集记录（DataCite）**：DOI / 登记类型 / 版本 / 登记题名 /
 *      概念 DOI / 许可证。
 *   CA9 **「同一事实两份副本」**：数据集的 DOI、类型、URL 在 `author.*` 与
 *      `publications[].software.*` 两处各写了一遍 ⇒ 必须一致。
 *   CA10 **门禁自己没被卸掉 + 空跑防护**：build 链里必须**逐字**可达本门禁；
 *      权威记录文件必须读得到且非空；**实际比对过的字段数**不得低于下限。
 *
 * 两个模式（同一套比较代码，不同的「权威侧」数据来源）：
 *   · **离线（默认）**：权威侧 = 仓内快照 `scripts/citation-authority.json`
 *     （由 `--refresh` 从权威 API 抓下来后提交进仓）。
 *     ⇒ **确定性、零网络** ⇒ 可以安全接在 build 链上（本门禁就接在链上）。
 *   · **在线（`--online`）**：权威侧 = **此刻**的权威 API。
 *     ⇒ 用来抓「快照被人手改过」与「权威记录自己变了（出版商更正）」两种情况。
 *     **不接在 build 链上**（网络 ⇒ 会假红）；由人按需手动跑。
 *   · **`--refresh`**：抓权威 API，把快照更新到最新（**改动会出现在 diff 里**，
 *     所以「改尺子」这件事是看得见的动作，而不是悄悄发生）。
 *
 * ⚠️ **本门禁的诚实边界**（写清楚才算数）：
 *   · **只管站内「自己声明」的引文事实**（site.js 的 publications 与其 software）。
 *     站内**散文**里对**他人**作品的引用（博客正文里那条 ESSD 论文的卷期页码）
 *     **不在本门禁视野内** —— 散文没有结构化字段可比对。
 *     要覆盖那一族，需要先把「引用」变成结构化数据，那是内容侧的一次取舍，
 *     本轮不代拍。
 *   · **权威记录本身也可能是有错的**（出版商存缴时写错）。本门禁只保证
 *     「站内与权威一致」，不保证「权威是对的」—— 后者要靠人读原始记录。
 *   · **许可证**：站内写的是通行写法「CC BY 4.0」，DataCite 登记的是 SPDX 标识
 *     「cc-by-4.0」⇒ 两者**本来就不同形**，本门禁比的是**归一化之后**的同一个值
 *     （大小写、连字符、空白归一），不是逐字。
 *     ⚠️ 同理，`software.publisher` 站内写「Zenodo」，DataCite 登记里是
 *     「Lyu yihang」（Zenodo 把数据作者填进了 publisher 字段）⇒ **这一项不比**
 *     （site.js 的注释已写明「publisher 是唯一没照抄登记的一项」）。
 *   · **ISSN 的两个角色**：权威记录用 `issn-type` 标明哪个是印刷版、哪个是电子版
 *     ⇒ 本门禁按角色逐个比；若某条权威记录没有 `issn-type`，则**只比集合**
 *     （两个 ISSN 都在、不多不少），不猜角色（**不猜**是这里的原则）。
 *
 * 环境变量（自测要在**副本**上注入缺陷，不能改仓库里的真文件）：
 *   SITE_DATA_PATH  —— 站内声明（site.js）的路径（默认 src/_data/site.js）
 *   AUTHORITY_PATH  —— 权威快照的路径（默认 scripts/citation-authority.json）
 *   PKG_PATH        —— package.json 的路径（默认仓库根的 package.json）
 *   CA_CROSSREF_BASE / CA_DATACITE_BASE —— 权威 API 的基址（默认即官方地址）
 *   CA_AUTHORITY_FIXTURE —— **仅供自测**：从本地 JSON 读「权威 API 的原始响应」，
 *                        不走网络（见 fetchAuthority 的说明）
 *   CA1_ON … CA10_ON —— 判据开关（只为自测的「判据级负对照」存在，默认恒为 true）
 */
"use strict";

const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");

const ROOT = path.resolve(__dirname, "..");
const SITE_DATA = process.env.SITE_DATA_PATH
  ? path.resolve(process.env.SITE_DATA_PATH)
  : path.join(ROOT, "src", "_data", "site.js");
const AUTHORITY_FILE = process.env.AUTHORITY_PATH
  ? path.resolve(process.env.AUTHORITY_PATH)
  : path.join(ROOT, "scripts", "citation-authority.json");
const PKG = process.env.PKG_PATH ? path.resolve(process.env.PKG_PATH) : path.join(ROOT, "package.json");
const CROSSREF_BASE = process.env.CA_CROSSREF_BASE || "https://api.crossref.org/works/";
const DATACITE_BASE = process.env.CA_DATACITE_BASE || "https://api.datacite.org/dois/";

/* ---------- 判据开关（只为自测的「判据级负对照」存在，默认恒为 true）---------- */
const CA1_ON = process.env.CA1_ON !== "0";
const CA2_ON = process.env.CA2_ON !== "0";
const CA3_ON = process.env.CA3_ON !== "0";
const CA4_ON = process.env.CA4_ON !== "0";
const CA5_ON = process.env.CA5_ON !== "0";
const CA6_ON = process.env.CA6_ON !== "0";
const CA7_ON = process.env.CA7_ON !== "0";
const CA8_ON = process.env.CA8_ON !== "0";
const CA9_ON = process.env.CA9_ON !== "0";
const CA10_ON = process.env.CA10_ON !== "0";

const problems = [];
function bad(msg) {
  problems.push(msg);
}

/* ---------------------------------------------------------------------------
 * 一、归一化：同一套规则用在两侧，避免「同一件事的不同写法」被判成不一致
 * ------------------------------------------------------------------------- */

/** 各种 Unicode 连字符 / 破折号 → ASCII '-'。 */
const DASHES = /[‐-―−]/g;

/**
 * 文本归一化：NFKC → 连字符归一 → 空白折叠 → 去首尾空白。
 * ⚠️ **大小写敏感**（不转小写）：Crossref 与 DataCite 对**同一篇作品**的
 * 登记题名在 "From" / "from" 上**确实不同**（实测：Crossref 记 "New Insights
 * **From** TRMM Legacy"，DataCite 记 "New Insights **from** TRMM Legacy"），
 * 而站内两处**各自**与对应的登记一致 ⇒ 转小写会把这份区别糊掉。
 */
function normText(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).normalize("NFKC").replace(DASHES, "-").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
}

/**
 * 许可证归一化：大写 → 连字符/下划线当空格 → 空白折叠。
 * ⇒ 站内的「CC BY 4.0」与 DataCite 的 SPDX「cc-by-4.0」归一后是同一个值。
 */
function normLicense(s) {
  if (s === null || s === undefined) return null;
  const t = String(s)
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t === "" ? null : t;
}

/**
 * URL 归一化：NFKC → 去尾斜杠 → 去 `/legalcode` 尾巴 → 转小写。
 * ⇒ 站内的「…/licenses/by/4.0/」与 DataCite 的「…/licenses/by/4.0/legalcode」
 * 归一后是同一个值（legalcode 是同一个许可证的另一种写法，不是另一份许可证）。
 */
function normUrl(s) {
  if (s === null || s === undefined) return null;
  const t = String(s)
    .normalize("NFKC")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/legalcode$/i, "")
    .toLowerCase();
  return t === "" ? null : t;
}

/** ORCID：去掉 URL 前缀，只留裸标识（站内存的就是裸标识）。 */
function normOrcid(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).trim().replace(/^https?:\/\/orcid\.org\//i, "").replace(/^urn:uuid:/i, "");
  return t === "" ? null : t;
}

/* ---------------------------------------------------------------------------
 * 二、站内声明（site.js）→ 一张「claim 清单」
 * ------------------------------------------------------------------------- */

/** 一条站内声明。kind: "article"（Crossref）或 "dataset"（DataCite）。 */
function collectSiteClaims(site) {
  const claims = [];
  const pubs = Array.isArray(site.publications) ? site.publications : [];
  for (const pub of pubs) {
    if (!pub || !pub.doi) continue;
    const d = pub.dates || {};
    claims.push({
      kind: "article",
      key: `crossref:${String(pub.doi).toLowerCase()}`,
      doi: String(pub.doi),
      fields: {
        title: pub.title ?? null,
        journal: pub.journal ?? null,
        shortJournal: pub.shortJournal ?? null,
        volume: pub.volume ?? null,
        issue: pub.issue ?? null,
        articleNumber: pub.articleNumber ?? null,
        pages: pub.pages ?? null,
        publisher: pub.publisher ?? null,
        issnPrint: pub.issn ? pub.issn.print ?? null : null,
        issnElectronic: pub.issn ? pub.issn.electronic ?? null : null,
        published: d.published ?? null,
        publishedOnline: d.publishedOnline ?? null,
        publishedPrint: d.publishedPrint ?? null,
        received: d.received ?? null,
        accepted: d.accepted ?? null,
        year: pub.year ?? null,
        month: pub.month ?? null,
        authors: (pub.authorList || []).map((a) => ({
          given: a.given ?? null,
          family: a.family ?? null,
          orcid: a.orcid ?? null,
        })),
        pdf: pub.pdf ?? null,
      },
    });
    if (pub.software && pub.software.doi) {
      const sw = pub.software;
      claims.push({
        kind: "dataset",
        key: `datacite:${String(sw.doi).toLowerCase()}`,
        doi: String(sw.doi),
        fields: {
          doi: sw.doi ?? null,
          resourceType: sw.resourceType ?? null,
          version: sw.version ?? null,
          registeredTitle: sw.registeredTitle ?? null,
          conceptDoi: sw.conceptDoi ?? null,
          license: sw.license ?? null,
          licenseUrl: sw.licenseUrl ?? null,
        },
      });
    }
  }
  return claims;
}

/**
 * 「同一事实两份副本」的那几组（CA9）。
 * 站内把数据集的 DOI / 类型 / URL 各写了两遍：`author.*` 与
 * `publications[].software.*` ⇒ 两处必须一致。
 */
function collectTwoCopyChecks(site) {
  const out = [];
  const auth = site.author || {};
  const pubs = Array.isArray(site.publications) ? site.publications : [];
  for (const pub of pubs) {
    if (!pub || !pub.software) continue;
    const sw = pub.software;
    out.push({
      label: `数据集 DOI（author.zenodoDoi ↔ publications["${pub.key}"].software.doi）`,
      kind: "doi",
      a: auth.zenodoDoi ?? null,
      b: sw.doi ?? null,
    });
    out.push({
      label: `数据集类型（author.zenodoType ↔ publications["${pub.key}"].software.resourceType）`,
      kind: "text",
      a: auth.zenodoType ?? null,
      b: sw.resourceType ?? null,
    });
    out.push({
      label: `数据集 URL（author.zenodo ↔ publications["${pub.key}"].software.url）`,
      kind: "url",
      a: auth.zenodo ?? null,
      b: sw.url ?? null,
    });
  }
  return out;
}

/* ---------------------------------------------------------------------------
 * 三、权威记录（快照 or 在线）→ 同一套字段形状
 * ------------------------------------------------------------------------- */

/** Crossref 的 `date-parts` → "YYYY-MM-DD"（缺日按 1 号算，Crossref 的惯例）。 */
function isoFromDateParts(d) {
  const p = d && d["date-parts"] && d["date-parts"][0];
  if (!Array.isArray(p) || p.length === 0) return null;
  const y = p[0];
  const m = p.length > 1 ? p[1] : 1;
  const day = p.length > 2 ? p[2] : 1;
  if (y === null || y === undefined) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 把一条 Crossref 记录投影成本门禁要比的字段形状。 */
function projectCrossref(m) {
  const assertion = {};
  for (const a of m.assertion || []) if (a && a.name) assertion[a.name] = a.value;
  const issnTypes = m["issn-type"] || [];
  const typedPrint = issnTypes.find((x) => x && x.type === "print");
  const typedElectronic = issnTypes.find((x) => x && x.type === "electronic");
  const issnArray = m.ISSN || [];
  const pdfLink = (m.link || []).find((l) => l && l["content-type"] === "application/pdf");
  return {
    title: (m.title || [])[0] ?? null,
    journal: (m["container-title"] || [])[0] ?? null,
    shortJournal: (m["short-container-title"] || [])[0] ?? null,
    volume: m.volume ?? null,
    issue: m.issue ?? null,
    articleNumber: m["article-number"] ?? null,
    pages: m.page ?? null,
    publisher: m.publisher ?? null,
    /* ⚠️ 角色只认 `issn-type`（权威记录自己标的那个）；没有它就留空 ——
       **不猜**（数组顺序不是权威声明）。集合比较另由 CA4 兜住。 */
    issnPrint: typedPrint ? typedPrint.value : null,
    issnElectronic: typedElectronic ? typedElectronic.value : null,
    issnAll: issnArray.slice(),
    issnRolesKnown: !!(typedPrint && typedElectronic),
    published: isoFromDateParts(m.published),
    publishedOnline: isoFromDateParts(m["published-online"]),
    publishedPrint: isoFromDateParts(m["published-print"]),
    received: assertion.received ?? null,
    accepted: assertion.accepted ?? null,
    authors: (m.author || []).map((a) => ({
      given: a.given ?? null,
      family: a.family ?? null,
      orcid: a.ORCID ?? null,
    })),
    pdf: pdfLink ? pdfLink.URL : null,
  };
}

/** 把一条 DataCite 记录投影成本门禁要比的字段形状。 */
function projectDatacite(a) {
  const rights = (a.rightsList || [])[0] || {};
  const versionOf = (a.relatedIdentifiers || []).find(
    (r) => r && r.relationType === "IsVersionOf" && r.relatedIdentifierType === "DOI"
  );
  return {
    doi: a.doi ?? null,
    resourceType: (a.types || {}).resourceTypeGeneral ?? null,
    version: a.version ?? null,
    registeredTitle: (a.titles || [])[0] ? (a.titles[0].title ?? null) : null,
    conceptDoi: versionOf ? versionOf.relatedIdentifier ?? null : null,
    license: rights.rightsIdentifier ?? null,
    licenseUrl: rights.rightsUri ?? null,
  };
}

/* ---------------------------------------------------------------------------
 * 四、比较
 * ------------------------------------------------------------------------- */

/** 一个字段比较项。kind 决定归一化方式。 */
function textCheck(siteVal, authVal) {
  return normText(siteVal) === normText(authVal);
}
function licenseCheck(siteVal, authVal) {
  return normLicense(siteVal) === normLicense(authVal);
}
function urlCheck(siteVal, authVal) {
  return normUrl(siteVal) === normUrl(authVal);
}
/**
 * DOI 比较：**大小写不敏感**。
 * ⚠️ DOI 的解析规则就是大小写不敏感的（doi.org 对 `10.1029/2026JD046836` 与
 *   `10.1029/2026jd046836` 一视同仁）⇒ 逐字比会在权威记录改了大小写时**假红**。
 */
function doiCheck(siteVal, authVal) {
  const a = normText(siteVal);
  const b = normText(authVal);
  if (a === null || b === null) return a === b;
  return a.toLowerCase() === b.toLowerCase();
}
/**
 * 数值比较（year / month）。
 * ⚠️ 必须**按数比**，不能逐字比：站内的 month 是数字 6，权威记录推出来的是
 * 字符串「06」⇒ 逐字比会判红，而它们说的是**同一件事**（这正是「假红」那一族）。
 */
function numberCheck(siteVal, authVal) {
  if (siteVal === null || siteVal === undefined) return authVal === null || authVal === undefined;
  if (authVal === null || authVal === undefined) return false;
  const a = Number(siteVal);
  const b = Number(authVal);
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  return a === b;
}

/** 论文（article）的字段比较表。 */
const ARTICLE_CHECKS = [
  { code: "CA2", field: "title", kind: "text", label: "题名" },
  { code: "CA2", field: "journal", kind: "text", label: "刊名" },
  { code: "CA2", field: "shortJournal", kind: "text", label: "刊名缩写" },
  { code: "CA3", field: "volume", kind: "text", label: "卷" },
  { code: "CA3", field: "issue", kind: "text", label: "期" },
  { code: "CA3", field: "pages", kind: "text", label: "页码" },
  { code: "CA3", field: "articleNumber", kind: "text", label: "文章号" },
  { code: "CA4", field: "publisher", kind: "text", label: "出版方" },
  { code: "CA7", field: "pdf", kind: "url", label: "VOR PDF 直链" },
];

/** 日期类比较（CA5）：站内的每个日期 ↔ 权威记录的同名日期。 */
const DATE_CHECKS = [
  { field: "published", label: "出版日期（published）" },
  { field: "publishedOnline", label: "上线日期（published-online）" },
  { field: "publishedPrint", label: "印刷日期（published-print）" },
  { field: "received", label: "收稿日期（received）" },
  { field: "accepted", label: "接收日期（accepted）" },
];

/** 数据集（dataset）的字段比较表。 */
const DATASET_CHECKS = [
  { code: "CA8", field: "doi", kind: "doi", label: "DOI" },
  { code: "CA8", field: "resourceType", kind: "text", label: "登记类型（resourceTypeGeneral）" },
  { code: "CA8", field: "version", kind: "text", label: "版本" },
  { code: "CA8", field: "registeredTitle", kind: "text", label: "登记题名" },
  { code: "CA8", field: "conceptDoi", kind: "doi", label: "概念 DOI（IsVersionOf）" },
  { code: "CA8", field: "license", kind: "license", label: "许可证（SPDX）" },
  { code: "CA8", field: "licenseUrl", kind: "url", label: "许可证 URL" },
];

const COMPARERS = {
  text: textCheck,
  license: licenseCheck,
  url: urlCheck,
  doi: doiCheck,
  number: numberCheck,
};

/** 比一个字段；不一致就记一条红因（带判据编号）。 */
function compareField(code, where, label, siteVal, authVal, kind) {
  const cmp = COMPARERS[kind] || textCheck;
  if (cmp(siteVal, authVal)) return true;
  bad(
    `${code} ${where} 的${label}与权威登记记录不一致 —— 站内是「${fmt(siteVal)}」，` +
      `权威记录是「${fmt(authVal)}」⇒ 站内这一条要么抄错了，要么权威记录变了。` +
      "（改哪一边属内容取舍；本门禁只负责把差集指出来。）"
  );
  return false;
}

function fmt(v) {
  if (v === null || v === undefined) return "（无）";
  if (Array.isArray(v)) return JSON.stringify(v);
  return String(v);
}

/** CA6：作者逐条按序比。 */
function compareAuthors(where, siteAuthors, authAuthors) {
  const a = Array.isArray(siteAuthors) ? siteAuthors : [];
  const b = Array.isArray(authAuthors) ? authAuthors : [];
  if (a.length !== b.length) {
    bad(
      `CA6 ${where} 的作者条数与权威登记记录不一致 —— 站内 ${a.length} 条、权威 ${b.length} 条。` +
        "（作者名单的长度也是事实：少一条就是漏署名，多一条就是挂错人。）"
    );
    return false;
  }
  let ok = true;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] || {};
    const y = b[i] || {};
    const g = normText(x.given) === normText(y.given);
    const f = normText(x.family) === normText(y.family);
    const o = normOrcid(x.orcid) === normOrcid(y.orcid);
    if (g && f && o) continue;
    ok = false;
    bad(
      `CA6 ${where} 的第 ${i + 1} 位作者与权威登记记录不一致 —— 站内「${fmt(x.given)} ${fmt(x.family)}」` +
        `（ORCID ${fmt(x.orcid)}），权威「${fmt(y.given)} ${fmt(y.family)}」（ORCID ${fmt(y.orcid)}）。` +
        "（作者**顺序**也是事实：次序错了，引用格式就错了。）"
    );
  }
  return ok;
}

/** CA4：ISSN 的两个角色 + 集合。 */
function compareIssns(where, sitePrint, siteElectronic, auth) {
  let ok = true;
  const siteSet = [sitePrint, siteElectronic].filter((x) => x !== null && x !== undefined).map(normText);
  const authSet = (auth.issnAll || []).map(normText).filter((x) => x !== null);
  const a = [...siteSet].sort();
  const b = [...authSet].sort();
  if (a.length !== b.length || a.some((x, i) => x !== b[i])) {
    ok = false;
    bad(
      `CA4 ${where} 的 ISSN 集合与权威登记记录不一致 —— 站内 {${siteSet.join(", ") || "（空）"}}，` +
        `权威 {${authSet.join(", ") || "（空）"}}。`
    );
  }
  if (auth.issnRolesKnown) {
    if (!compareField("CA4", where, "印刷版 ISSN", sitePrint, auth.issnPrint, "text")) ok = false;
    if (!compareField("CA4", where, "电子版 ISSN", siteElectronic, auth.issnElectronic, "text")) ok = false;
  }
  return ok;
}

/* ---------------------------------------------------------------------------
 * 五、权威侧数据来源：快照（离线）或在线 API
 * ------------------------------------------------------------------------- */

function readSnapshot(file) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const records = Array.isArray(raw.records) ? raw.records : [];
  const map = new Map();
  for (const r of records) {
    if (r && r.id) map.set(String(r.id).toLowerCase(), r);
  }
  return { raw, map };
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    /* 按协议选模块：http 只在自测的本地假服务器上用（生产只走 https）。 */
    const mod = url.startsWith("http://") ? http : https;
    const req = mod.get(
      url,
      { headers: { "User-Agent": "MeteoHub-Check/1.0 (mailto:github.lvyihang.top)" } },
      (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => {
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode} ${url}`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(new Error(`解析失败 ${url}: ${e.message}`));
          }
        });
      }
    );
    req.setTimeout(20000, () => req.destroy(new Error(`超时 ${url}`)));
    req.on("error", reject);
  });
}

/**
 * 在线取一条权威记录 → 投影后的字段。
 *
 * ⚠️ `CA_AUTHORITY_FIXTURE`：**自测专用** —— 从本地 JSON 文件读「权威 API 的
 * 原始响应」，不走网络。
 *   为什么需要它：自测要证明**在线那条路**（原始响应 → 投影 → 比对）也是通的，
 *   而起一个本地假服务器、让子进程去连它，在某些受限环境里连不上
 *   （实测：本机沙箱里子进程连父进程的 127.0.0.1 会**挂住**⇒ 只能超时，
 *   那不是代码的错，但会让自测变成「一档永远红的假红」）⇒ 改用「本地原始响应文件」，
 *   **同样覆盖在线那条代码路径，且完全确定、无网络**。
 *   文件形状：{"records": {"crossref:<doi>": <Crossref 原始 message>,
 *                          "datacite:<doi>": <DataCite 原始 data>}}
 *   缺条目 ⇒ 模拟「取不到权威记录」。
 */
async function fetchAuthority(claim) {
  if (process.env.CA_AUTHORITY_FIXTURE) {
    const file = path.resolve(process.env.CA_AUTHORITY_FIXTURE);
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const records = (raw && raw.records) || {};
    const hit = records[claim.key];
    if (!hit) throw new Error(`本地权威响应夹具里没有 ${claim.key}`);
    return claim.kind === "article" ? projectCrossref(hit) : projectDatacite(hit);
  }
  if (claim.kind === "article") {
    const m = await fetchJson(CROSSREF_BASE + encodeURIComponent(claim.doi));
    return projectCrossref(m.message || m);
  }
  const d = await fetchJson(DATACITE_BASE + encodeURIComponent(claim.doi));
  return projectDatacite((d.data && d.data.attributes) || {});
}

/* ---------------------------------------------------------------------------
 * 六、主流程
 * ------------------------------------------------------------------------- */

const MODE = (() => {
  const args = process.argv.slice(2);
  if (args.includes("--refresh")) return "refresh";
  if (args.includes("--online")) return "online";
  return "offline";
})();

function loadSiteData() {
  try {
    delete require.cache[require.resolve(SITE_DATA)];
  } catch (e) {
    /* 还没 require 过 —— 无所谓 */
  }
  return require(SITE_DATA);
}

async function main() {
  let site;
  try {
    site = loadSiteData();
  } catch (e) {
    console.error("站内引文权威对账门禁未通过：\n");
    console.error(`  ✗ CA1 读不到站内声明（${SITE_DATA}）：${e.message}`);
    console.error("");
    process.exit(1);
  }

  const claims = collectSiteClaims(site);

  /* ---------- CA1：覆盖度（双向） ---------- */
  let snapshot = null;
  if (MODE === "offline" || MODE === "refresh") {
    try {
      snapshot = readSnapshot(AUTHORITY_FILE);
    } catch (e) {
      if (MODE === "refresh") {
        /* 第一次生成快照时文件还不存在 —— 那不是失败，只是「没有上一版可 diff」。 */
        snapshot = { raw: null, map: new Map() };
      } else {
        snapshot = null;
      }
    }
  }

  if (CA1_ON) {
    if (claims.length === 0) {
      bad(
        "CA1 站内一条引文声明都没收集到（site.js 的 publications 为空）—— " +
          "门禁没有比对过任何东西；「没报错」和「没问题」长得一模一样。"
      );
    }
    if (MODE === "offline") {
      if (!snapshot) {
        bad(
          `CA1 读不到权威快照（${AUTHORITY_FILE}）—— 门禁没有权威侧可比对。` +
            "（快照由 `npm run check:citation-authority-refresh` 生成。）"
        );
      } else {
        if (snapshot.map.size === 0) {
          bad("CA1 权威快照里一条记录都没有 —— 门禁没有权威侧可比对。");
        }
        for (const c of claims) {
          if (!snapshot.map.has(c.key.toLowerCase())) {
            bad(
              `CA1 站内声明的 ${c.kind === "article" ? "论文" : "数据集"} DOI ${c.doi} ` +
                "在权威快照里没有对应记录 —— 这一条**从来没有被核过**。"
            );
          }
        }
        const claimedKeys = new Set(claims.map((c) => c.key.toLowerCase()));
        for (const id of snapshot.map.keys()) {
          if (!claimedKeys.has(id)) {
            bad(
              `CA1 权威快照里有孤儿记录「${id}」—— 站内已经不再声明它了，` +
                "快照却还留着（⇒ 快照与站内声明已经对不上，差集得有人看一眼）。"
            );
          }
        }
      }
    }
  }

  /* ---------- 取权威侧 ---------- */
  const authorityOf = new Map();
  if (MODE === "offline" && snapshot) {
    for (const c of claims) {
      const rec = snapshot.map.get(c.key.toLowerCase());
      if (rec && rec.fields) authorityOf.set(c.key, rec.fields);
    }
  } else if (MODE === "online" || MODE === "refresh") {
    for (const c of claims) {
      try {
        authorityOf.set(c.key, await fetchAuthority(c));
      } catch (e) {
        /* 取不到 ⇒ 这一条**没有结论** ⇒ 记成 CA1 的红因（不静默跳过），
           但**不中止**：别的记录仍要核。 */
        bad(
          `CA1 取权威记录失败（${c.kind === "article" ? "论文" : "数据集"} ${c.doi}）：${e.message} —— ` +
            "这一条本轮**没有结论**（不是「没问题」，是「判不了」）。"
        );
      }
    }
  }

  /* ---------- CA2–CA8：逐字段比对 ---------- */
  let compared = 0;
  for (const c of claims) {
    const auth = authorityOf.get(c.key);
    if (!auth) continue;
    const where = `${c.kind === "article" ? "论文" : "数据集"} ${c.doi}`;

    if (c.kind === "article") {
      for (const chk of ARTICLE_CHECKS) {
        if (chk.code === "CA2" && !CA2_ON) continue;
        if (chk.code === "CA3" && !CA3_ON) continue;
        if (chk.code === "CA4" && !CA4_ON) continue;
        if (chk.code === "CA7" && !CA7_ON) continue;
        compared++;
        compareField(chk.code, where, chk.label, c.fields[chk.field], auth[chk.field], chk.kind);
      }
      if (CA4_ON) {
        compared++;
        compareIssns(where, c.fields.issnPrint, c.fields.issnElectronic, auth);
      }
      if (CA5_ON) {
        for (const d of DATE_CHECKS) {
          compared++;
          compareField("CA5", where, d.label, c.fields[d.field], auth[d.field], "text");
        }
        /* year / month 是 published 的另两个副本（站内自己就是这么写的） */
        const pub = normText(auth.published);
        const pubYear = pub ? pub.slice(0, 4) : null;
        const pubMonth = pub ? pub.slice(5, 7) : null;
        compared++;
        compareField("CA5", where, "年（published 的年）", c.fields.year, pubYear, "number");
        compared++;
        compareField("CA5", where, "月（published 的月）", c.fields.month, pubMonth, "number");
      }
      if (CA6_ON) {
        compared++;
        compareAuthors(where, c.fields.authors, auth.authors);
      }
    } else {
      if (!CA8_ON) continue;
      for (const chk of DATASET_CHECKS) {
        compared++;
        compareField(chk.code, where, chk.label, c.fields[chk.field], auth[chk.field], chk.kind);
      }
    }
  }

  /* ---------- CA9：同一事实两份副本 ---------- */
  /* ⚠️ CA9 的比较**不计入** `compared`：它比的是站内两份副本之间的一致性，
     与「有没有核过权威记录」无关 —— 把它算进去会让 CA10 的空跑防护**永远不触发**
     （站内只要有一篇带 software 的论文，compared 就 ≥ 3）⇒ 那正是
     「看起来在、其实不生效」那一族。 */
  if (CA9_ON) {
    for (const chk of collectTwoCopyChecks(site)) {
      compareField("CA9", "站内", chk.label, chk.a, chk.b, chk.kind);
    }
  }

  /* ---------- CA10：门禁自己没被卸掉 + 空跑防护 ---------- */
  if (CA10_ON) {
    try {
      const pkg = JSON.parse(fs.readFileSync(PKG, "utf8"));
      const build = String((pkg.scripts && pkg.scripts.build) || "");
      if (!/npm run check:citation-authority(?![-\w])/.test(build) && !require("./lib/gate-wired.cjs").isWiredViaRunner(build, path.basename(__filename))) {
        bad(
          "CA10 package.json 的 build 链里没有 `npm run check:citation-authority` —— " +
            "门禁被卸掉了（不跑的门禁不会报错，build 照样 exit 0）。"
        );
      }
    } catch (e) {
      bad(`CA10 读不到 package.json（${PKG}）：${e.message}`);
    }
    if (MODE !== "refresh" && compared === 0) {
      bad(
        "CA10 一个字段都没比对过 —— 门禁没有结论；「没报错」和「没问题」长得一模一样。"
      );
    }
  }

  /* ---------- --refresh：把快照更新到最新（改动会出现在 diff 里） ---------- */
  if (MODE === "refresh") {
    const records = [];
    for (const c of claims) {
      const fields = authorityOf.get(c.key) || {};
      records.push({
        id: c.key,
        authority: c.kind === "article" ? "crossref" : "datacite",
        doi: c.doi,
        source:
          c.kind === "article"
            ? CROSSREF_BASE + encodeURIComponent(c.doi)
            : DATACITE_BASE + encodeURIComponent(c.doi),
        fetched_at: new Date().toISOString(),
        fields,
      });
    }
    const out = {
      $comment:
        "权威登记记录快照 —— 由 `npm run check:citation-authority-refresh` 从 Crossref / " +
        "DataCite 抓取生成。**它是外部事实的副本，不是站内自己写的数据**：改它等于改尺子，" +
        "而 diff 会把这件事显出来（对比 scripts/check-citation-authority.cjs 的说明）。",
      generated_at: new Date().toISOString(),
      records,
    };
    const next = JSON.stringify(out, null, 2) + "\n";
    const prev = fs.existsSync(AUTHORITY_FILE) ? fs.readFileSync(AUTHORITY_FILE, "utf8") : "";
    fs.writeFileSync(AUTHORITY_FILE, next, "utf8");
    console.log(`✓ 权威快照已更新：${AUTHORITY_FILE}`);
    if (prev && prev !== next) {
      console.log("  ⚠️ 内容与更新前不同 —— **请自己看一眼 diff**：");
      console.log("     是权威记录变了，还是上一次抓错了？");
    }
  }

  /* ---------- 汇总 ---------- */
  if (problems.length) {
    console.error("站内引文权威对账门禁未通过：\n");
    problems.forEach((p) => console.error(`  ✗ ${p}`));
    console.error("");
    process.exit(1);
  }

  const nArticle = claims.filter((c) => c.kind === "article").length;
  const nDataset = claims.filter((c) => c.kind === "dataset").length;
  const src =
    MODE === "online" ? "权威 API（本轮实时）" : `权威快照（${path.basename(AUTHORITY_FILE)}）`;
  console.log(
    `站内引文权威对账门禁通过：核了 ${nArticle} 条论文声明、${nDataset} 条数据集声明，` +
      `比对 ${compared} 个字段；权威侧取自${src}。`
  );
  console.log(
    "  ⚠️ 边界：站内**散文**里对他人作品的引用不在本门禁视野内（没有结构化字段可比对）；" +
      "权威记录本身也可能是出版商存缴时写错的 —— 本门禁只保证「站内与权威一致」。"
  );
}

main().catch((e) => {
  console.error("站内引文权威对账门禁未通过：\n");
  console.error(`  ✗ CA1 门禁自身异常：${e && e.stack ? e.stack : e}`);
  console.error("");
  process.exit(1);
});
