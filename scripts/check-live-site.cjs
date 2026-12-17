#!/usr/bin/env node
/**
 * 线上部署核查门禁 —— 守住"**发出去的**站点"和"**建出来的**产物"是同一个东西。
 *
 * 为什么要有这条（本仓库反复吃过的那个病的最后一块）：
 *   本仓库已有的 15 道门禁**全部只查本地产物**（_site/）。
 *   于是"本地是对的"和"线上是对的"之间有一段**没人看守**的距离：
 *     · 部署没发生 → 线上跑的是上一次部署（实测 2026-10-19：线上仍是 10-16 那版，
 *       /papers/ /publications.bib /publications.ris /feed.xml 四条 404，
 *       canonical 与 sitemap 还带着已下线的 /MeteoHub/ 前缀）；
 *     · 部署了但口径变了（site.url 写错）→ 本地门禁全绿，线上 canonical 指向别处。
 *   这两种情况在日志里被**十几个场次各自手工 curl 发现过一遍**，
 *   而"每个场次重新发现一次"本身说明：**缺的是自动告警，不是缺发现能力**。
 *
 *   本门禁把这段距离变成一道可重复的检查：
 *     · 本地跑（npm run check:live）→ 巡检时一条命令出结论；
 *     · 部署后跑（CI 的 verify-live job）→ 部署完立刻知道线上对不对。
 *
 * 九条判据：
 *   L1 线上每个产物路由都返回 200（路由集**由本地 _site 推导**，不是手写清单）
 *   L2 线上 HTML 的 canonical / og:url 与本地**同路径**、且**指向本次部署的 origin**；
 *      另外逐条核对 **og:image** 与 **JSON-LD 里的站内口径**
 *      （站内口径 ＝ 相对地址，或 origin 是本站的绝对地址；站外地址不比对）
 *   L3 线上 sitemap 里的每个 <loc> 都可达（抓"sitemap 指向 404 / 指向别的站"）
 *   L4 线上 sitemap 的 <loc> **路径集合**与本地一致（抓"sitemap 是旧版"）
 *   L5 线上 HTML 的 JSON-LD 块都能被 JSON.parse 解析（抓"发出去的是坏的"）
 *   L6 线上 feed.xml 至少有一个 <item>，且每个 item 的 <link> 都可达
 *   L7 线上**响应头**：HSTS 必须在且 max-age ≥ 1 年；HTML 页面的 content-type
 *      媒体类型必须是 text/html（抓「传输安全被降级」「页面被当成下载而不是渲染」）
 *      —— 这一条把此前**每轮手工 curl 一次**的复核变成自动告警（2026-10-28 场次）
 *   L8 线上产物的**内容**与基准产物**逐字节一致**（只抹掉 origin 与构建时刻字段）
 *      —— 前七条守的是**形状**（路由在不在、口径指向哪、路径集、能否解析、头对不对），
 *      而"线上发出去的**正文**是不是当前这份产物的正文"**没人守**（2026-11-15 场次）
 *   L9 线上**这次部署对应的是哪个提交**，与本地 HEAD 差几轮
 *      —— L8 报的是「**哪几个文件**不一样」，人要的那句话是「**落后了几轮**」
 *      （2026-11-15 一手核实：GitHub 的 deployments 接口直接给出部署对应的提交 sha）
 *
 * ⚠️ **为什么 L2/L3/L4/L6 比的是"路径"而不是整串 URL**：
 *   整串比较把两种**不同的故障**混成一条红因：
 *     ① 路径不一致 → 发出去的口径漂了（旧的 /MeteoHub/ 子路径前缀没去掉）；
 *     ② origin 不对 → 线上页面在对外声明一个别人家的地址。
 *   而且整串比较在本机夹具自测下**必然假红**（线上 origin 是 127.0.0.1，
 *   本地期望是 site.url）。拆成两段判，两种故障都判得准，自测也不会假红。
 *
 * ⚠️ **L2 为什么比对「一组」发出去的口径，而不只是 canonical 与 og:url**（缺陷 D76）：
 *   2026-10-22 实测线上旧部署：每页的 canonical 与 og:url 都带着已下线的
 *   /MeteoHub/ 子路径前缀，而**同一批页面里的 og:image（3 条）与 JSON-LD 里的
 *   站内 URL 口径（url / image / @id …）也带着同一个前缀** —— 其中 og:image 与
 *   JSON-LD 的 image 指向的地址在线上**真的 404**（社交分享图取不到）。
 *   那时 L2 只查 canonical 与 og:url ⇒ **门禁只报了 6 类漂移里的 2 类**，
 *   剩下 4 类没人看守。
 *   所以 L2 现在守的是**一组**发出去的口径：canonical、og:url、og:image、
 *   以及 JSON-LD 里的站内口径（按结构指针逐条）。
 *   ⚠️ JSON-LD 里的**站外**地址（sameAs / doi.org / AGU 落地页 / 单位主页…）
 *     **一律不比对** —— 它们本来就该指向站外，比对它们只会制造假红。
 *
 * ⚠️ 本门禁**不接进 build 链**（联网的检查放进离线构建里，构建就不复现了；
 *   而且 build 跑在 deploy **之前**，那时线上还是上一次部署）。
 *   它在 scripts/check-gates-wired.cjs 的 EXEMPT 里显式登记了理由 ——
 *   那里的机制说明写得很清楚："必须联网、必须人工介入"的门禁走登记。
 *   ⚠️ 登记豁免的代价是"没人跑 = 没人知道"，所以本门禁**必须**至少有一处
 *   自动调用点：.github/workflows/deploy.yml 的 verify-live job（部署后必跑）。
 *
 * ⚠️ **本门禁自己能不能触发，由另一个文件证明**：scripts/test-live-site.cjs
 *   （注入矩阵，test- 前缀 → 不匹配接线门禁的 GATE_FILE_RE）接在 build 链上，
 *   每次构建都会验证这六条判据**结构上**还能判红。门禁自己也要自证。
 *
 * 用法：
 *   node scripts/check-live-site.cjs                 # 查线上（地址取 site.url）
 *   node scripts/check-live-site.cjs --base URL      # 查别的地址（自测用）
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SITE = process.env.SITE_DIR
  ? path.resolve(process.env.SITE_DIR)
  : path.join(ROOT, "_site");

/* 线上地址：唯一来源是 site.url（绝对 URL 口径的基准），不另设配置。 */
let SITE_URL = "";
try {
  SITE_URL = (require(path.join(ROOT, "src/_data/site.js")).url || "").replace(/\/+$/, "");
} catch {
  /* 读不到就靠 --base 传入 */
}

/* 部署生效有延迟 → L1 对失败路由重试。间隔可调（自测时置 0，不必干等）。 */
let retryDelayMs = Number(process.env.LIVE_CHECK_RETRY_DELAY_MS ?? 8000);
const RETRY_ROUNDS = 2;

/* HSTS 的 max-age 下限（秒）= 31536000（1 年）。
   ⚠️ 为什么是 1 年：HSTS 预装清单的要求就是 1 年；低于一年，浏览器只在很短的
      时间里记住「这个站必须走 HTTPS」⇒ 实质等于没有 HSTS。
      GitHub Pages 现在给的是 31556952（365.25 天）⇒ 基线离下限还有余量。 */
const HSTS_MIN_MAX_AGE = 31536000;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : "";
};

/* ---------- 小工具 ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const attrMap = (tag) => {
  const out = {};
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return out;
};
const canonicalOf = (html) => {
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const a = attrMap(tag);
    if ((a.rel || "").toLowerCase().split(/\s+/).includes("canonical")) return a.href || "";
  }
  return "";
};
const ogUrlOf = (html) => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const a = attrMap(tag);
    if ((a.property || "").toLowerCase() === "og:url") return a.content || "";
  }
  return "";
};
const jsonLdBlocks = (html) =>
  (html.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || []).map(
    (b) => b.replace(/^[\s\S]*?>/, "").replace(/<\/script>[\s\S]*$/, "")
  );
const routeOf = (rel) =>
  rel === "index.html" ? "/" : rel.endsWith("/index.html") ? "/" + rel.slice(0, -"index.html".length) : "/" + rel;

/* ---------- URL 拆分：路径与 origin 分开判 ---------- */
const parseUrl = (u) => {
  try {
    return new URL(u);
  } catch {
    return null;
  }
};
const originOf = (u) => (parseUrl(u) || {}).origin || "";
const pathOf = (u) => (parseUrl(u) || {}).pathname || "";

/* ---------- 站内口径：把「发出去的地址」拆成 路径 + origin ---------- */
/**
 * 一个值像不像「地址」。
 * 刻意**不认裸相对路径**（"assets/x.jpg"）：JSON-LD 里 "Yihang Lyu" 这类普通字符串
 * 会被 new URL() 解析成一条路径 ⇒ 会被误当成站内口径。
 */
const isUrlLike = (v) => typeof v === "string" && (/^https?:\/\//i.test(v) || v.startsWith("/"));

/**
 * 把一个地址拆成 { path, origin, raw }；相对地址按 base 展开。
 * path 里带上 hash（"#person" 这类锚点是地址的一部分，只比路径会漏）。
 */
function addrOf(v, base) {
  if (!isUrlLike(v)) return null;
  if (/^https?:\/\//i.test(v)) {
    const u = parseUrl(v);
    return u ? { path: u.pathname + u.hash, origin: u.origin, raw: v } : null;
  }
  if (!base) return null;
  const u = parseUrl(new URL(v, base).href);
  return u ? { path: u.pathname + u.hash, origin: originOf(base), raw: v } : null;
}

/** 一页里的 og:image 地址（逐条，文档顺序）。 */
const ogImagesOf = (html) => {
  const out = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const a = attrMap(tag);
    if ((a.property || "").toLowerCase() === "og:image") out.push(a.content || "");
  }
  return out;
};

/** JSON.parse，坏 JSON 返回 null（坏 JSON 由 L5 报，不在这里重复报）。 */
const safeJson = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

/** 把一块 JSON-LD 里的字符串值摊平成「结构指针 → 值」。 */
function flattenStrings(node, prefix, out) {
  if (typeof node === "string") {
    out.set(prefix, node);
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((v, i) => flattenStrings(v, prefix ? `${prefix}[${i}]` : `[${i}]`, out));
    return out;
  }
  if (node && typeof node === "object") {
    for (const k of Object.keys(node)) flattenStrings(node[k], prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

/**
 * 一块 JSON-LD 里的**站内口径**：结构指针 → 地址。
 * 只收站内的（相对地址，或绝对地址且 origin == 本站 origin）；
 * 站外地址（sameAs / doi.org / AGU 落地页 / 单位主页…）**一律不比对** ——
 * 它们本来就该指向站外，比对它们只会制造假红。
 */
function siteUrlMap(blockText, siteOrigin) {
  const out = new Map();
  if (!siteOrigin) return out;
  const obj = safeJson(blockText);
  if (!obj) return out;
  for (const [ptr, v] of flattenStrings(obj, "", new Map())) {
    const a = addrOf(v, siteOrigin);
    if (!a || a.origin !== siteOrigin) continue;
    out.set(ptr, v);
  }
  return out;
}

/* ---------- 收集本地产物 → 期望值 ---------- */
function collectLocal(dir) {
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (!e.name.startsWith("._")) files.push(p);
    }
  })(dir);
  return files.map((f) => {
    const rel = path.relative(dir, f).split(path.sep).join("/");
    const body = fs.readFileSync(f);
    const isHtml = rel.endsWith(".html");
    const isXml = rel.endsWith(".xml");
    const item = { rel, route: routeOf(rel), isHtml, isXml, body };
    if (isHtml) {
      const html = body.toString("utf8");
      item.canonical = canonicalOf(html);
      item.ogUrl = ogUrlOf(html);
      item.ogImages = ogImagesOf(html);
      const blocks = jsonLdBlocks(html);
      item.jsonLdCount = blocks.length;
      /* 这一页的「本站 origin」：从 canonical / og:url 取 —— 它们是站内仅有的两处
         绝对地址基准。站内口径只认「相对地址」或「origin == 本站 origin」的绝对地址。 */
      const siteOrigin = originOf(item.canonical) || originOf(item.ogUrl);
      item.jsonLdSite = [];
      blocks.forEach((b, i) => {
        for (const [ptr, v] of siteUrlMap(b, siteOrigin)) {
          item.jsonLdSite.push({ block: i, pointer: ptr, url: v });
        }
      });
    }
    if (isXml) item.text = body.toString("utf8");
    return item;
  });
}

/* ---------- 抓线上 ---------- */
async function grab(url, binary) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(25000),
    headers: { "user-agent": "MeteoHub-live-check/1.0" },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  /* 响应头也带回来（L7 要看 HSTS 与 content-type）—— fetch 的 Headers
     取值不区分大小写，键名一律小写。 */
  return { status: res.status, text: binary ? "" : buf.toString("utf8"), buf, headers: res.headers };
}

async function grabAll(base, items) {
  const out = new Map();
  const CONC = 8;
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const it = items[i++];
      const url = base + it.route;
      try {
        const r = await grab(url, !it.isHtml && !it.isXml);
        out.set(it.rel, { ...r, url, error: null });
      } catch (e) {
        out.set(it.rel, { status: 0, text: "", buf: null, url, error: e.message });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONC, items.length) }, worker));
  return out;
}

/* ---------- 判据用的两个比较器 ---------- */
/**
 * 比较"本地期望的 URL"与"线上实际的 URL"，返回红因数组。
 *
 * 两个维度分开判，因为它们是**两种不同的故障**：
 *   ① 路径不一致 → 发出去的口径漂了（典型：旧的 /MeteoHub/ 子路径前缀没去掉）；
 *   ② 线上 origin ≠ 本次部署的 origin → 线上页面在对外声明一个别人家的地址。
 * 整串比较会把这两件事混成一条红因；本机夹具自测下（线上 origin 是 127.0.0.1，
 * 本地期望是 site.url）整串比较还必然假红。
 */
function urlDiff({ route, what, local, live, baseOrigin }) {
  const out = [];
  if (!local || !live) return out;
  const lp = pathOf(local);
  const gp = pathOf(live);
  if (lp !== gp) {
    out.push(
      `L2 线上 ${route} 的 ${what} 路径与本地不一致：线上「${gp}」/ 本地「${lp}」—— ` +
        `发出去的口径漂了（典型：旧的 /MeteoHub/ 子路径前缀没去掉），线上跑的不是当前代码。`
    );
  }
  const go = originOf(live);
  if (go && go !== baseOrigin) {
    out.push(
      `L2 线上 ${route} 的 ${what} 指向的不是本次部署的站：线上「${go}」/ 本次部署「${baseOrigin}」—— ` +
        `站点在对外声明一个别人家的地址。`
    );
  }
  return out;
}

/**
 * 检查一个外链是否可达。
 * 只对**本次部署自己的 origin** 下的地址发请求：指向别的站的 <loc>/<link>
 * 本身就是要报的错，没必要（也不该）去请求第三方。
 */
async function reachable(url, baseOrigin, label) {
  const go = originOf(url);
  if (go && go !== baseOrigin) {
    return [`${label} 指向的不是本次部署的站：线上「${go}」/ 本次部署「${baseOrigin}」。`];
  }
  try {
    const res = await grab(url, true);
    if (res.status !== 200) return [`${label} 返回 ${res.status} —— 它指向的地址不可达。`];
  } catch (e) {
    return [`${label} 连不上（${e.message}）。`];
  }
  return [];
}

/**
 * 多重集差集：返回 **b 里有、a 里没有**的元素（按出现次数配对，不按集合）。
 * 名字里写清方向，是因为"方向写反"会让红因把两栏内容对调 ——
 * 那样红因是**假话**，比不报还坏。
 */
const extraIn = (a, b) => {
  const m = new Map();
  for (const x of a) m.set(x, (m.get(x) || 0) + 1);
  const out = [];
  for (const x of b) {
    const c = m.get(x) || 0;
    if (c > 0) m.set(x, c - 1);
    else out.push(x);
  }
  return out;
};

/* ---------- L8 的比较器：逐字节比内容 ---------- */
/**
 * 每次构建**必变**的字段只有两处 —— 抹掉它们再比，其余一字不差。
 *
 *   robots.txt 的 `# generated-at:` —— eleventy.config.js 的 buildStamp filter
 *     在构建那一刻生成 ⇒ 同一份源码构建两次，这一行就不一样。
 *   feed.xml 的 `<lastBuildDate>` —— 同一个 buildStamp 的另一个出口。
 *
 * ⚠️ **sitemap.xml 不在抹除名单里**（这是个容易想当然的地方）：
 *   它的 `<lastmod>` 取的是该页依赖闭包里**最晚的 git 提交时间**
 *   （lastCommitTime filter）⇒ **同一份源码构建两次，sitemap 逐字节相同**
 *   ⇒ 它变了就意味着**内容真的变了**（或线上是旧版）
 *   ⇒ 抹掉它等于把这条判据的牙齿拔掉（它会变成一条永远绿的判）。
 */
const BUILD_STAMP_FIELDS = {
  "robots.txt": [/^# generated-at: .*$/gm],
  "feed.xml": [/<lastBuildDate>[^<]*<\/lastBuildDate>/g],
};

/* 文本类产物：按**文本**比（先归一化）；其余按**字节**比。 */
const TEXT_SUFFIXES = [
  ".html",
  ".xml",
  ".txt",
  ".json",
  ".css",
  ".js",
  ".svg",
  ".map",
  ".webmanifest",
];

const ORIGIN_TOKEN = "ORIGIN";
const STAMP_TOKEN = "STAMP";

function isTextArtifact(rel) {
  const low = rel.toLowerCase();
  return TEXT_SUFFIXES.some((s) => low.endsWith(s));
}

/**
 * 把 origin 抹成同一个占位符。
 *
 * 为什么连**基准里的** origin 也要抹：基准产物里的绝对地址写的是**本站 origin**
 * （site.url），而线上那份写的是**这次部署的 origin** —— 在夹具自测里两者本来就
 * 不同（夹具发在 127.0.0.1）⇒ 不抹就必然对不上，那不是缺陷，是口径差。
 * ⚠️ 两边**都**抹掉全部已知 origin（含对方那个）：夹具的 localize 只改
 *    html/xml/json/txt/md/rb，CSS/JS 里的 origin 不会被改 ⇒ 只抹自己那侧
 *    会把「夹具没改到」误报成「线上内容漂了」。
 */
function normalizeOrigins(text, origins) {
  let out = text;
  for (const o of origins) {
    if (o) out = out.split(o).join(ORIGIN_TOKEN);
  }
  return out;
}

function stripBuildStamps(text, rel) {
  const pats = BUILD_STAMP_FIELDS[rel];
  if (!pats) return text;
  let out = text;
  for (const p of pats) out = out.replace(p, STAMP_TOKEN);
  return out;
}

/** 第一个不同的位置（长度不同也给出位置）。 */
function firstDiffIndex(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/** 取一段一眼能看懂的上下文（换行与连续空白压平）。 */
function excerpt(text, at) {
  const flat = text.slice(Math.max(0, at - 40), at + 80).replace(/\s+/g, " ").trim();
  return flat.length > 110 ? flat.slice(0, 110) + "…" : flat;
}

/**
 * 基准产物里的「本站 origin」—— **从产物本身取，不从配置取**。
 *
 * 为什么不能只靠 site.url（src/_data/site.js）：
 *   夹具自测的「判据级负对照」会把门禁源码**复制**一份到临时目录再 require；
 *   那份副本的 __dirname 不在仓内 ⇒ 它按 __dirname 推出来的仓根读不到
 *   src/_data/site.js ⇒ site.url 取空 ⇒ **本站 origin 抹不掉** ⇒
 *   基准里的绝对地址与线上那份（夹具 origin）比不上 ⇒ 凭空冒出一片假红。
 *   ⇒ 改成从**基准产物自己的 canonical** 取 origin：基准是同一份产物，
 *   无论门禁跑在哪儿都取得到 ⇒ 假红消失。
 */
function siteOriginOf(localItems) {
  const home = localItems.find((f) => f.rel === "index.html");
  const src = (home && (home.canonical || home.ogUrl)) || "";
  return originOf(src) || "";
}

/**
 * 比一个产物文件：线上那份与基准那份是不是同一份内容。
 *
 * @param {object} f 本地产物条目（collectLocal 产出，带 body / rel / route）
 * @param {object} liveItem 线上那一份（grab 产出，带 buf / status）
 * @param {object} opts { origins: string[] }
 * @returns {null | {at:number, local:string, live:string, binary:boolean}}
 *          null = 同一份；线上没取到时返回 null（那一格由 L1 负责报）
 */
function contentMismatch(f, liveItem, opts) {
  /* ⚠️ **线上这一份不是 200 ⇒ 本条不判**：那是 L1 的活（"线上路由 X 返回 404"）。
     少了这一句 ⇒ 同一个事实（线上少了这个文件）会出**两条**红因（L1 说缺路由、
     L8 说内容不一致）⇒ 「一条事实一条红因」被破掉。 */
  if (!liveItem || !liveItem.buf || liveItem.status !== 200) return null;
  const lb = f.body;
  const rb = liveItem.buf;
  if (lb.length === rb.length && lb.equals(rb)) return null;
  if (isTextArtifact(f.rel)) {
    const a = stripBuildStamps(normalizeOrigins(lb.toString("utf8"), opts.origins), f.rel);
    const b = stripBuildStamps(normalizeOrigins(rb.toString("utf8"), opts.origins), f.rel);
    if (a === b) return null;
    const at = firstDiffIndex(a, b);
    return { at, local: excerpt(a, at), live: excerpt(b, at), binary: false };
  }
  const at = firstDiffIndex(lb, rb);
  return {
    at,
    local: `（二进制，基准 ${lb.length} 字节）`,
    live: `（二进制，线上 ${rb.length} 字节）`,
    binary: true,
  };
}

/**
 * 把基准产物与线上产物逐个比一遍，返回**对不上**的那些。
 * @param {object[]} localItems collectLocal 产出
 * @param {Map} liveMap grabAll 产出（键是 rel）
 * @param {object} opts { origins: string[] }
 */
function findContentMismatches(localItems, liveMap, opts) {
  const out = [];
  for (const f of localItems) {
    const m = contentMismatch(f, liveMap.get(f.rel), opts);
    if (m) out.push({ f, m });
  }
  return out;
}

/* ---------- L9：线上这次部署对应的是哪个提交 ---------- */
/**
 * 「线上落后于源码」这件事，此前只能靠人看出来。
 *
 *   L8 能报「**哪几个文件**不一样」，但报不出「**落后了几轮**」——
 *   而人要的那句话恰恰是后者（「线上还是 11-05 那一版，本地多了 N 轮」）。
 *
 * 2026-11-15 / 2026-11-17 **一手核实**（**公开仓，无需鉴权**）：
 *   GET /repos/<owner>/<repo>/deployments?environment=github-pages&per_page=1
 *   → 直接给出线上这次部署对应的**提交 sha**（实测 2026-11-17：sha=22add563…、
 *     created_at=2026-11-05T15:49:05Z、该次部署的最新状态 = success）。
 *   ⇒ 有了它，「落后 N 个提交」就从**看出来的**变成**算出来的**：
 *     `git rev-list --count <部署 sha>..HEAD` ⇒ 落后几轮；
 *     `git diff --name-only <部署 sha>..HEAD -- src/` ⇒ 内容改了哪些文件。
 * ⚠️ **`pages/builds/latest` 不可用**：实测返回 **404**（2026-11-17 复测仍 404）
 *   ⇒ 别照抄别处的写法。
 *
 * ⚠️ **为什么「取不到」判「这一档不成立」而不是判红**：
 *   取不到 ＝ 网络不通 / 限流 / 仓库改名 / 站点改由别的仓发布
 *   ⇒ 那是**这把尺子量不了**，不是**线上有问题**
 *   ⇒ 判红会把「尺子没量到」说成「量到有问题」⇒ 假红
 *   ⇒ 与本仓既有的「前提不在场就不报」口径一致。
 * ⚠️ **但「取不到」也不是「没问题」**：本条会留一条**明确的 note**
 *   （写明「这一档不成立」），不让它长得像「查过了，没问题」。
 */
const DEPLOY_API_BASE = (process.env.LIVE_DEPLOY_API_BASE || "https://api.github.com").replace(
  /\/+$/,
  ""
);
const DEPLOY_ENVIRONMENT = process.env.LIVE_DEPLOY_ENVIRONMENT || "github-pages";

/** 本地 git 仓根（env 优先；否则从当前目录往上找 .git）。找不到 ⇒ null。 */
function findGitDir() {
  const env = process.env.LIVE_GIT_DIR;
  if (env) return fs.existsSync(path.join(env, ".git")) ? env : null;
  let dir = process.cwd();
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** 跑一条 git 命令，取标准输出；失败 ⇒ null（不抛）。 */
function gitOut(dir, args) {
  try {
    return execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** 只关心「成功没有」的 git 调用（cat-file -e / merge-base --is-ancestor）。 */
function gitOk(dir, args) {
  try {
    execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** 从 remote 地址里认 owner/repo（**只认 github.com**）。认不出 ⇒ null。 */
function parseRepoSlug(url) {
  const u = (url || "").trim();
  const pats = [
    /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/,
    /^ssh:\/\/git@github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/,
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/,
  ];
  for (const p of pats) {
    const m = p.exec(u);
    if (m) return `${m[1]}/${m[2]}`;
  }
  return null;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "MeteoHub-live-check/1.0",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
  try {
    return { ok: true, json: await res.json() };
  } catch (e) {
    return { ok: false, reason: `返回不是合法 JSON（${e.message}）` };
  }
}

/** 取「最近一次 github-pages 部署」的 sha。取不到 ⇒ {ok:false, reason}。 */
async function fetchLatestDeployment(slug) {
  const url =
    `${DEPLOY_API_BASE}/repos/${slug}/deployments` +
    `?environment=${encodeURIComponent(DEPLOY_ENVIRONMENT)}&per_page=1`;
  let r;
  try {
    r = await fetchJson(url);
  } catch (e) {
    return { ok: false, reason: `连不上 deployments 接口（${e.message}）` };
  }
  if (!r.ok) return { ok: false, reason: `deployments 接口${r.reason}` };
  if (!Array.isArray(r.json)) return { ok: false, reason: "deployments 接口的返回不是数组" };
  if (!r.json.length) {
    return { ok: false, reason: `仓库 ${slug} 上没有 ${DEPLOY_ENVIRONMENT} 环境的部署记录` };
  }
  const d = r.json[0] || {};
  if (!d.sha) return { ok: false, reason: "部署记录里没有 sha 字段" };
  return { ok: true, sha: d.sha, createdAt: d.created_at || "", statusesUrl: d.statuses_url || "" };
}

/**
 * L9 的全部判断。返回 {problems, notes}。
 *
 * @param {object} [opts]
 *   · `opts.deploy === null` ⇒ **整条不跑**（自测里用它把 L9 关掉，
 *     免得联网判据在每档夹具里都发一次请求、也免得它干扰既有档位的断言）；
 *   · `opts.deploy` 是函数 ⇒ 取它给的部署记录（自测注入用），
 *     签名 `(slug) => {ok, sha, createdAt, statusesUrl}` 或 `{ok:false, reason}`。
 */
async function evaluateDeployLag(opts) {
  const problems = [];
  const notes = [];
  const o = opts || {};
  /* verdict：sync = 线上就是本地 HEAD；lag = 线上落后/分叉；unknown = 这一档不成立。 */
  const verdict = { state: "unknown" };
  if (o.deploy === null) return { problems, notes, verdict };

  const gitDir = findGitDir();
  if (!gitDir) {
    notes.push(
      "L9 这一档**不成立**（当前目录不在 git 仓里 ⇒ 读不到本地 HEAD，也算不出落后几轮）—— 这不是「线上没问题」。"
    );
    return { problems, notes, verdict };
  }
  const head = gitOut(gitDir, ["rev-parse", "HEAD"]);
  if (!head) {
    notes.push(
      "L9 这一档**不成立**（git rev-parse HEAD 失败 ⇒ 本地没有可比的提交）—— 这不是「线上没问题」。"
    );
    return { problems, notes, verdict };
  }
  const slug = parseRepoSlug(gitOut(gitDir, ["remote", "get-url", "origin"]) || "");
  if (!slug) {
    notes.push(
      "L9 这一档**不成立**（origin remote 不是 github.com 的仓库地址 ⇒ 判不出线上部署对应哪个提交）—— 这不是「线上没问题」。"
    );
    return { problems, notes, verdict };
  }

  const dep = o.deploy ? await o.deploy(slug) : await fetchLatestDeployment(slug);
  if (!dep || !dep.ok) {
    notes.push(
      `L9 这一档**不成立**（${(dep && dep.reason) || "取不到线上部署记录"}）—— 这不是「线上没问题」，是这把尺子没量到。`
    );
    return { problems, notes, verdict };
  }
  const sha = dep.sha;

  /* 最常见的那一格：线上部署的就是本地 HEAD ⇒ 同步 ⇒ 不红，但**必须留正向确认**
     （「没报错」与「判据压根没跑」长得一模一样）。 */
  if (sha === head) {
    notes.push(`L9 线上这次部署对应本地 HEAD（${head.slice(0, 7)}）—— 线上与源码同步。`);
    verdict.state = "sync";
    return { problems, notes, verdict };
  }

  /* 最新一次部署可能**还没成功**（进行中 / 失败）⇒ 那不是「线上落后」，
     是「这次部署还没成」⇒ 不据此判落后（避免把一次还没发完的部署说成旧版）。 */
  if (dep.statusesUrl) {
    let st;
    try {
      st = await fetchJson(dep.statusesUrl);
    } catch (e) {
      st = { ok: false, reason: e.message };
    }
    if (st.ok && Array.isArray(st.json) && st.json.length) {
      const state = st.json[0].state || "";
      if (state && state !== "success") {
        notes.push(
          `L9 这一档**不成立**（线上最近一次 ${DEPLOY_ENVIRONMENT} 部署的状态是「${state}」⇒ 还没部署完/没成功，不据此判「落后」）—— 这不是「线上没问题」。`
        );
        return { problems, notes, verdict };
      }
    }
  }

  /* 部署的那个 sha 不在本仓历史里 ⇒ 「这一档不成立」（站点可能已改由别的仓发布）。 */
  if (!gitOk(gitDir, ["cat-file", "-e", `${sha}^{commit}`])) {
    notes.push(
      `L9 这一档**不成立**（线上部署的提交 ${sha.slice(0, 7)} 不在本仓历史里 ⇒ 站点可能已改由别的仓发布）—— 这不是「线上没问题」。`
    );
    return { problems, notes, verdict };
  }

  const when = dep.createdAt ? `（${dep.createdAt}）` : "";
  const deployIsAncestor = gitOk(gitDir, ["merge-base", "--is-ancestor", sha, head]);
  const localIsAncestor = gitOk(gitDir, ["merge-base", "--is-ancestor", head, sha]);

  if (deployIsAncestor) {
    const behind = gitOut(gitDir, ["rev-list", "--count", `${sha}..${head}`]) || "?";
    const files = gitOut(gitDir, ["diff", "--name-only", `${sha}..${head}`, "--", "src/"]) || "";
    const m = files ? files.split("\n").filter(Boolean).length : 0;
    const cfgChanged = gitOk(gitDir, [
      "diff",
      "--quiet",
      `${sha}..${head}`,
      "--",
      "eleventy.config.js",
    ])
      ? false
      : true;
    problems.push(
      `L9 线上这次部署对应的是 ${sha.slice(0, 7)}${when}，本地 HEAD 是 ${head.slice(0, 7)} —— ` +
        `**落后 ${behind} 个提交**；其中 src/ 变了 **${m}** 个文件` +
        `${cfgChanged ? "（构建配置 eleventy.config.js 也在其中）" : ""}。` +
        `线上跑的还是旧内容（L8 点名是**哪些文件**漂了，这条报的是**落后了几轮**）。`
    );
  } else if (localIsAncestor) {
    const ahead = gitOut(gitDir, ["rev-list", "--count", `${head}..${sha}`]) || "?";
    problems.push(
      `L9 线上这次部署对应的是 ${sha.slice(0, 7)}${when}，本地 HEAD 是 ${head.slice(0, 7)} —— ` +
        `线上比本地 HEAD **新 ${ahead} 个提交**（本地 HEAD 不是线上那一版的祖先）⇒ 本地 HEAD 落后于线上。`
    );
  } else {
    problems.push(
      `L9 线上这次部署对应的是 ${sha.slice(0, 7)}${when}，本地 HEAD 是 ${head.slice(0, 7)} —— ` +
        `这两个提交**不是祖先关系**（线上跑的那一份不在本地 HEAD 的历史里）⇒ 两边已经分叉。`
    );
  }
  verdict.state = "lag";
  return { problems, notes, verdict };
}

/* ---------- 九条判据 ---------- */
/**
 * 跑一遍全部判据。
 * @param {string} base 线上地址（本地夹具自测时指向 127.0.0.1）
 * @param {string} expectedDir 期望值来源目录（本地 _site）
 * @param {object} [opts] 判据的可注入点（自测用；见 evaluateDeployLag 的说明）
 */
async function runChecks(base, expectedDir, opts) {
  const problems = [];
  const notes = [];
  const local = collectLocal(expectedDir);
  const baseOrigin = originOf(base);

  const htmlLocal = local.filter((f) => f.isHtml);
  const xmlLocal = local.filter((f) => f.isXml);

  /* L1：线上每个产物路由都返回 200 */
  const live = await grabAll(base, local);
  const failed = local.filter((f) => (live.get(f.rel) || {}).status !== 200);
  if (failed.length) {
    /* 部署后 Pages 生效有延迟 → 对失败的路由重试再定论 */
    for (let round = 0; round < RETRY_ROUNDS && failed.length; round++) {
      if (retryDelayMs > 0) await sleep(retryDelayMs);
      const retry = await grabAll(base, failed);
      for (const f of failed) {
        const r = retry.get(f.rel);
        if (r && r.status === 200) live.set(f.rel, r);
      }
    }
    const still = local.filter((f) => (live.get(f.rel) || {}).status !== 200);
    for (const f of still) {
      const r = live.get(f.rel) || {};
      problems.push(
        `L1 线上路由 ${f.route} 返回 ${r.status || "连不上"}${r.error ? `（${r.error}）` : ""}，` +
          `本地 ${f.rel} 是存在的 —— 线上这次部署**没发全**（或被 CDN 缓存了旧版）。`
      );
    }
    if (still.length < failed.length) {
      notes.push(`L1 有 ${failed.length - still.length} 条路由在重试后恢复（部署生效延迟）。`);
    }
  }

/* ---------- 探测明文 HTTP 是否强制跳转 HTTPS（GitHub Pages Enforce HTTPS） ---------- */
async function probeHttpEnforcesHttps(base) {
  let u;
  try {
    u = new URL(base);
  } catch {
    return { ok: false, detail: "URL 无法解析" };
  }
  if (u.protocol !== "https:") return { ok: false, detail: "非 HTTPS 站点" };
  const httpUrl = `http://${u.host}/`;
  try {
    const res = await fetch(httpUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { "user-agent": "MeteoHub-live-check/1.0" },
    });
    const loc = res.headers.get("location") || "";
    const isRedirect = res.status === 301 || res.status === 302 || res.status === 307 || res.status === 308;
    let locOk = false;
    if (loc) {
      try {
        const target = new URL(loc, httpUrl);
        locOk = target.protocol === "https:" && target.host.toLowerCase() === u.host.toLowerCase();
      } catch {
        locOk = false;
      }
    }
    if (isRedirect && locOk) {
      return { ok: true, status: res.status, location: loc };
    }
    return { ok: false, detail: `HTTP ${res.status}${loc ? ` → ${loc}` : "（未跳转 HTTPS）"}` };
  } catch (e) {
    return { ok: false, detail: `探测失败（${e.message}）` };
  }
}

/* ---------- L7：线上响应头 —— 传输安全与内容类型 ----------
   * 两格：
   *   ① **传输安全**：若线上返回 HSTS，其 max-age 必须 ≥ 1 年；
   *      若未返回 HSTS（2026-12 实测 GitHub Pages 自定义域名如 jekyllrb.com /
   *      pages.github.com / github.lvyihang.top 均不发送 HSTS，且仓库无权自定义响应头），
   *      则实测明文 HTTP 是否强制 301/308 跳转至同主机 HTTPS（Enforce HTTPS）——
   *      未开启 Enforce HTTPS（如明文返回 200）依然当场判红。
   *   ② **HTML 页面的 content-type 媒体类型必须是 text/html**。 */
  if (htmlLocal.length > 0 && live.size > 0) { // L7 起点（自测的负对照替换这一行）
    const home = local.find((f) => f.rel === "index.html");
    const homeLive = home ? live.get(home.rel) : null;
    if (homeLive && homeLive.status === 200 && homeLive.headers) {
      const hsts = homeLive.headers.get("strict-transport-security");
      if (!hsts) {
        const redirectProbe =
          opts && opts.httpRedirect !== undefined
            ? opts.httpRedirect
            : base.startsWith("https://")
              ? await probeHttpEnforcesHttps(base)
              : { ok: false, detail: "未启用 HTTPS 重定向" };
        if (redirectProbe && redirectProbe.ok) {
          notes.push(
            `L7 线上未下发 HSTS（GitHub Pages 自定义域名默认不下发），已实测明文 HTTP ` +
              `${redirectProbe.status} 强制跳转至 ${redirectProbe.location}（Enforce HTTPS 已生效 ✔）。`
          );
        } else {
          problems.push(
            `L7 线上首页没有 strict-transport-security（HSTS），且明文 HTTP 未强制跳转 HTTPS` +
              `${redirectProbe && redirectProbe.detail ? `（${redirectProbe.detail}）` : ""} —— ` +
              `传输安全已降级，请检查仓库 Settings → Pages → Enforce HTTPS 或边缘代理配置。`
          );
        }
      } else {
        const m = /max-age\s*=\s*(\d+)/i.exec(hsts);
        const maxAge = m ? Number(m[1]) : 0;
        if (!m || maxAge < HSTS_MIN_MAX_AGE) {
          problems.push(
            `L7 线上首页的 strict-transport-security 只有「${hsts}」—— max-age 低于 ` +
              `${HSTS_MIN_MAX_AGE} 秒（1 年）⇒ 浏览器只会在很短时间里记住"这个站必须走 HTTPS"，` +
              `实质等于没有 HSTS。`
          );
        } else {
          notes.push(
            `L7 线上首页的 strict-transport-security = 「${hsts}」（max-age ${maxAge} ≥ 1 年 ✔）。`
          );
        }
      }
    } else {
      notes.push("L7 前提不在场（线上首页没取到）⇒ 本条没判 —— 那由 L1 负责报。");
    }
    const wrongType = [];
    let typeChecked = 0;
    for (const f of htmlLocal) {
      const r = live.get(f.rel);
      if (!r || r.status !== 200 || !r.headers) continue;
      typeChecked++;
      const ct = r.headers.get("content-type") || "";
      const media = ct.split(";")[0].trim().toLowerCase();
      if (media !== "text/html") wrongType.push(`${f.route}（${ct || "无 content-type"}）`);
    }
    if (wrongType.length) {
      problems.push(
        `L7 线上有 ${wrongType.length} 个 HTML 页面不是以 text/html 发出的：${wrongType.join("、")} —— ` +
          `浏览器会把它们当成**下载**而不是渲染（典型原因：托管方式变了，静态文件被当成二进制发）。`
      );
    } else if (typeChecked > 0) {
      notes.push(`L7 线上 ${typeChecked} 个返回 200 的 HTML 页面，content-type 都是 text/html ✔。`);
    }
  }

  /* L2：线上 canonical / og:url —— 路径与本地一致、origin 是本次部署的 */
  for (const f of htmlLocal) {
    const r = live.get(f.rel);
    if (!r || r.status !== 200) continue;
    const html = r.text;
    const gc = canonicalOf(html);
    const go = ogUrlOf(html);
    if (f.canonical && !gc) {
      problems.push(
        `L2 线上 ${f.route} 少了 canonical（本地有：${f.canonical}）—— 发出去的是旧版或被改坏了。`
      );
    } else {
      problems.push(
        ...urlDiff({ route: f.route, what: "canonical", local: f.canonical, live: gc, baseOrigin })
      );
    }
    if (f.ogUrl && !go) {
      problems.push(
        `L2 线上 ${f.route} 少了 og:url（本地有：${f.ogUrl}）—— 发出去的是旧版或被改坏了。`
      );
    } else {
      problems.push(
        ...urlDiff({ route: f.route, what: "og:url", local: f.ogUrl, live: go, baseOrigin })
      );
    }

    /* L2（续）：og:image —— 按「地址集合」比，**不按下标比**。
       旧部署的图片数量与文件名都可能与本地不同（实测：线上 3 张 PNG、本地 1 张 JPEG），
       按下标配对会错位 ⇒ 报出来的红因是假的。 */
    const localOgs = f.ogImages || [];
    if (localOgs.length) {
      const localOrigin = originOf(f.canonical) || originOf(f.ogUrl);
      const liveOgs = ogImagesOf(html);
      if (!liveOgs.length) {
        problems.push(
          `L2 线上 ${f.route} 少了 og:image（本地有 ${localOgs.length} 条）—— 发出去的是旧版或被改坏了。`
        );
      } else {
        const localPaths = localOgs.map((v) => (addrOf(v, localOrigin) || {}).path).filter(Boolean);
        const livePaths = liveOgs.map((v) => (addrOf(v, baseOrigin) || {}).path).filter(Boolean);
        const localOnly = extraIn(livePaths, localPaths);
        const liveOnly = extraIn(localPaths, livePaths);
        if (localOnly.length || liveOnly.length) {
          problems.push(
            `L2 线上 ${f.route} 的 og:image 与本地不是同一组：本地有、线上没有 ${localOnly.length} 条` +
              `${localOnly.length ? "（" + localOnly.slice(0, 3).join(", ") + "）" : ""}；` +
              `线上有、本地没有 ${liveOnly.length} 条` +
              `${liveOnly.length ? "（" + liveOnly.slice(0, 3).join(", ") + "）" : ""}。` +
              `发出去的口径漂了（典型：旧的 /MeteoHub/ 子路径前缀没去掉），线上跑的不是当前代码。`
          );
        }
      }
      /* origin 维度：og:image 指向别人家的站（路径一样也要报） */
      for (const v of liveOgs) {
        if (!/^https?:\/\//i.test(v)) continue;
        const o = originOf(v);
        if (o && o !== baseOrigin) {
          problems.push(
            `L2 线上 ${f.route} 的 og:image 指向的不是本次部署的站：线上「${o}」/ 本次部署「${baseOrigin}」—— ` +
              `站点在对外声明一个别人家的地址。`
          );
        }
      }
    }

    /* L2（续）：JSON-LD 里的站内口径 —— 按「结构指针」逐条比。
       站外地址（sameAs / doi.org / AGU 落地页…）不参与比对：它们本来就该指向站外。 */
    if (f.jsonLdSite && f.jsonLdSite.length) {
      const localOrigin = originOf(f.canonical) || originOf(f.ogUrl);
      const liveMaps = jsonLdBlocks(html).map((b) => flattenStrings(safeJson(b), "", new Map()));
      const missing = [];
      const drifted = [];
      const foreign = [];
      for (const e of f.jsonLdSite) {
        const map = liveMaps[e.block];
        const v = map ? map.get(e.pointer) : undefined;
        if (typeof v !== "string") {
          missing.push(e.pointer);
          continue;
        }
        const la = addrOf(e.url, localOrigin);
        const ga = addrOf(v, baseOrigin);
        if (!la || !ga) {
          drifted.push({ pointer: e.pointer, live: v, local: e.url });
          continue;
        }
        if (ga.origin !== baseOrigin) {
          foreign.push({ pointer: e.pointer, origin: ga.origin });
          continue;
        }
        if (ga.path !== la.path) {
          drifted.push({ pointer: e.pointer, live: ga.path, local: la.path });
        }
      }
      if (missing.length) {
        problems.push(
          `L2 线上 ${f.route} 的 JSON-LD 少了 ${missing.length} 条站内口径` +
            `（例：${missing.slice(0, 3).join(", ")}）—— 发出去的是旧版或被改坏了。`
        );
      }
      if (drifted.length) {
        const d = drifted[0];
        problems.push(
          `L2 线上 ${f.route} 的 JSON-LD 站内口径与本地不一致：${drifted.length} 条对不上` +
            `（例：${d.pointer} 线上「${d.live}」/ 本地「${d.local}」）—— ` +
            `发出去的口径漂了（典型：旧的 /MeteoHub/ 子路径前缀没去掉），线上跑的不是当前代码。`
        );
      }
      if (foreign.length) {
        problems.push(
          `L2 线上 ${f.route} 的 JSON-LD 站内口径 ${foreign[0].pointer} 指向的不是本次部署的站：` +
            `线上「${foreign[0].origin}」/ 本次部署「${baseOrigin}」。`
        );
      }
    }
  }

  /* L3 + L4：线上 sitemap */
  const sitemapLocal = xmlLocal.find((f) => f.rel === "sitemap.xml");
  const sitemapLive = local.find((f) => f.rel === "sitemap.xml");
  if (sitemapLocal) {
    const r = live.get("sitemap.xml");
    if (r && r.status === 200) {
      const locs = (r.text.match(/<loc>[^<]*<\/loc>/g) || []).map((s) =>
        s.replace(/<\/?loc>/g, "").trim()
      );
      if (!locs.length) {
        problems.push("L3 线上 sitemap.xml 里一条 <loc> 都没有 —— 线上发出去的是空 sitemap。");
      }
      for (const loc of locs) {
        problems.push(...(await reachable(loc, baseOrigin, `L3 线上 sitemap 里的 ${loc}`)));
      }
      const localLocs = (sitemapLocal.text.match(/<loc>[^<]*<\/loc>/g) || []).map((s) =>
        s.replace(/<\/?loc>/g, "").trim()
      );
      const localOnly = extraIn(locs.map(pathOf), localLocs.map(pathOf));
      const liveOnly = extraIn(localLocs.map(pathOf), locs.map(pathOf));
      if (localOnly.length || liveOnly.length) {
        problems.push(
          `L4 线上 sitemap 与本地不是同一份：本地有、线上没有 ${localOnly.length} 条` +
            `${localOnly.length ? "（" + localOnly.slice(0, 3).join(", ") + "）" : ""}；` +
            `线上有、本地没有 ${liveOnly.length} 条` +
            `${liveOnly.length ? "（" + liveOnly.slice(0, 3).join(", ") + "）" : ""}。` +
            `这说明线上 sitemap 是旧版（或发出去的 site.url 变了）。`
        );
      }
    }
  } else if (sitemapLive) {
    problems.push("L4 本地没有 sitemap.xml，但线上有 —— 本地产物与线上的不是同一份。");
  }

  /* L5：线上 HTML 的 JSON-LD 块能解析 */
  for (const f of htmlLocal) {
    const r = live.get(f.rel);
    if (!r || r.status !== 200) continue;
    const blocks = jsonLdBlocks(r.text);
    if (!blocks.length) {
      problems.push(`L5 线上 ${f.route} 一块 JSON-LD 都没有（本地有 ${f.jsonLdCount} 块）。`);
      continue;
    }
    for (let i = 0; i < blocks.length; i++) {
      try {
        JSON.parse(blocks[i]);
      } catch (e) {
        problems.push(
          `L5 线上 ${f.route} 的第 ${i + 1} 块 JSON-LD 解析失败：${e.message} —— ` +
            `发出去的结构化数据是坏的。`
        );
      }
    }
  }

  /* L6：线上 feed.xml 至少一个 item，且 item 链接可达 */
  const feedLocal = local.find((f) => f.rel === "feed.xml");
  if (feedLocal) {
    const r = live.get("feed.xml");
    if (r && r.status === 200) {
      const items = (r.text.match(/<item>/g) || []).length;
      if (!items) {
        problems.push(
          "L6 线上 feed.xml 一个 <item> 都没有（本地有）—— 订阅源在读者手里是空的。"
        );
      }
      const links = (r.text.match(/<link>([^<]*)<\/link>/g) || [])
        .map((s) => s.replace(/<\/?link>/g, "").trim())
        .filter((u) => /^https?:\/\//.test(u));
      for (const u of links.slice(0, 20)) {
        problems.push(...(await reachable(u, baseOrigin, `L6 线上 feed.xml 里的条目链接 ${u}`)));
      }
    }
  }

  /* ---------- L8：线上产物的**内容** == 基准产物的内容（逐字节） ----------
   *
   * 为什么前七条不够（这是 2026-11-15 场次**实测**出来的，不是推演）：
   *   L1–L7 守的全是**形状** —— 路由在不在、canonical/og 指向哪、sitemap 的路径集、
   *   JSON-LD 能不能解析、响应头对不对。
   *   而"线上发出去的**正文**是不是当前这份产物的正文"**一条都没守**。
   *   实测（2026-11-15）：线上部署停在 2026-11-05，而 src/ 在 11-09 / 11-11 / 11-12
   *   有三次提交（正文里的 DOI 变成可点链接、首页降水图原样嵌进讲同一份数据的那篇、
   *   站内笔记与正式论文互链）⇒ **线上正文落后源码三轮提交**，
   *   而 L1–L7 **一条都不红**（路由没变、路径没变、口径没变、头没问题）。
   *   ⇒ 缺的不是"发现能力"（那是有的），缺的是**自动告警**。
   *
   * 比法：**逐字节**，只抹掉两类**每次构建必变**的东西（见 BUILD_STAMP_FIELDS）
   *   ＋ origin（基准与线上写的 origin 本来就可能不同，见 normalizeOrigins）。
   *   其余一字不差：正文、样式、脚本、图片、XML、BibTeX 全部比。
   *
   * ⚠️ **诚实边界**：
   *   ① 「线上比基准多出来的文件」**不判**（本仓每次部署都是整份 `_site` 重新发布，
   *      不会留下旧文件；真要判得靠线上目录枚举，那要另外一套协议）。
   *   ② **基准产物本身是不是当前源码构建出来的**，不归本条判 —— 归 build 链的
   *      门禁 18（sitemap lastmod 必须是真实提交时间；源码改了而产物没重建 ⇒ 判红）。
   *      CI 的 verify-live job 用的是**刚部署上去的那份产物**做基准 ⇒ 天然是新的。
   *   ③ 线上没取到的文件不在本条判（那一格是 L1 的活），本条只判**取到了但内容不同**。 */
  if (!local.length) {
    problems.push(
      "L8 基准产物目录里一个文件都没有 —— 这一档**不成立**（没有可比的东西），" +
        "不是「线上没问题」。"
    );
  } else {
    const origins = [
      ...new Set(
        [siteOriginOf(local), originOf(SITE_URL) || "", baseOrigin].filter(Boolean)
      ),
    ];
    /* ↓ 这一行是**判据级负对照**的锚点：把它换成 `let contentMismatches = [];`
       就等于把整条 L8 卸掉 ⇒ 同一个注入必须转绿 ⇒ 证明那条红确实是 L8 判出来的。 */
    let contentMismatches = findContentMismatches(local, live, { origins });
    /* CDN 边缘可能还在发旧副本 ⇒ 重取一次再定论（与 L1 同一思路，
       免得"部署刚生效"的一次偶发不一致变成一条假红）。 */
    if (contentMismatches.length) {
      for (let round = 0; round < RETRY_ROUNDS && contentMismatches.length; round++) {
        if (retryDelayMs > 0) await sleep(retryDelayMs);
        const retry = await grabAll(base, contentMismatches.map((x) => x.f));
        contentMismatches = contentMismatches.filter((x) => {
          const r = retry.get(x.f.rel);
          return !r || !r.buf || !!contentMismatch(x.f, r, { origins });
        });
      }
    }
    const shown = contentMismatches.slice(0, 10);
    for (const x of shown) {
      problems.push(
        `L8 线上 ${x.f.route} 的内容与本地产物不一致（${x.m.binary ? "字节" : "字符"} ${x.m.at} 处起不同）—— ` +
          `线上「${x.m.live}」/ 本地「${x.m.local}」—— ` +
          `线上跑的不是这份产物（发出去的是旧版，或这次部署没生效）。`
      );
    }
    if (contentMismatches.length > shown.length) {
      problems.push(
        `L8 还有 ${contentMismatches.length - shown.length} 个产物文件内容不一致（略）。`
      );
    }
    if (!contentMismatches.length) {
      /* ⚠️ **必须留一条正向确认**："没报错"与"判据压根没跑"长得一模一样。 */
      notes.push(
        `L8 比对了 ${local.length} 个产物文件（文本类先抹掉 origin 与构建时刻字段再比），` +
          `线上内容与基准产物逐字节一致。`
      );
    }
  }

  /* ---------- L9：线上这次部署对应的是哪个提交 ----------
   *
   * 为什么要有这一条（2026-11-15 一手核实 ⇒ 2026-11-17 落地）：
   *   L8 报的是「**哪几个文件**不一样」，人要的那句话是「**落后了几轮**」。
   *   而「落后几轮」是可以**算**出来的 —— GitHub 的 deployments 接口直接给出
   *   线上这次部署对应的提交 sha（公开仓、无需鉴权）。
   * ⚠️ **取不到就判「这一档不成立」**（不是判红）：网络不通 / 限流 / 站点改由
   *   别的仓发布 ⇒ 那是尺子量不了，不是线上有问题 ⇒ 判红就是把「没量到」
   *   说成「量到有问题」。
   * ⚠️ **但也不许装作没问题**：本条会留一条写明「这一档不成立」的 note。 */
  /* ↓ 这一行是**判据级负对照**的锚点：把它换成
     `const l9 = { problems: [], notes: [] };` 就等于把整条 L9 卸掉
     ⇒ 同一个注入必须转绿 ⇒ 证明那条红确实是 L9 判出来的。 */
  const l9 = await evaluateDeployLag(opts);
  for (const p of l9.problems) problems.push(p);
  for (const n of l9.notes) notes.push(n);

  return {
    problems,
    notes,
    counts: { routes: local.length, html: htmlLocal.length },
    deploy: l9.verdict,
  };
}

/* ---------- 导出（供注入矩阵复用） ---------- */
module.exports = { runChecks, collectLocal, originOf, pathOf, evaluateDeployLag };

/* ---------- 入口 ---------- */
if (require.main === module) {
  const base = (opt("--base") || SITE_URL).replace(/\/+$/, "");
  if (!base) {
    console.error("线上核查门禁未通过：\n");
    console.error("  ✗ 拿不到要检查的地址：site.url 读不到，也没给 --base。");
    process.exit(1);
  }
  if (!fs.existsSync(SITE)) {
    console.error("线上核查门禁未通过：\n");
    console.error(`  ✗ 找不到产物目录 ${SITE}，请先运行 npm run build`);
    process.exit(1);
  }
  runChecks(base, SITE).then(({ problems, notes, counts, deploy }) => {
    if (problems.length) {
      console.error("线上核查门禁未通过：\n");
      problems.forEach((p) => console.error(`  ✗ ${p}`));
      notes.forEach((n) => console.error(`  · ${n}`));
      console.error("");
      process.exit(1);
    }
    console.log(
      `线上核查门禁通过：${base} 上 ${counts.routes} 个产物路由全部 200；` +
        `canonical / og:url 的路径与本地一致且指向本次部署的 origin；` +
        `og:image 与 JSON-LD 里的站内口径也与本地一致；` +
        `sitemap 与本地同一份且每条可达；JSON-LD 全部可解析；feed 条目链接可达；` +
        `线上产物内容与本地产物逐字节一致；` +
        (deploy && deploy.state === "sync"
          ? `线上这次部署对应的提交与本地 HEAD 一致。`
          : `线上这次部署对应的提交**这一档不成立**（见下方 note）—— 它没给出「同步」的结论。`)
    );
    notes.forEach((n) => console.log(`  · ${n}`));
  });
}
