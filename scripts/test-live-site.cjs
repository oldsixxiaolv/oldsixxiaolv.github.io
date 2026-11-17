#!/usr/bin/env node
/**
 * 线上核查门禁的**注入矩阵** —— 证明那八条判据**结构上还能触发**。
 *
 * 为什么单独一个文件：
 *   scripts/check-live-site.cjs 本身是**联网**门禁，已在
 *   scripts/check-gates-wired.cjs 的 EXEMPT 里登记豁免（不能进 build 链）。
 *   而接线门禁的 GW2 判据是**按文件**判的："既是豁免项、又被接在 build 链上"
 *   → 状态自相矛盾 → 判红。**同一个文件**没法既豁免又在 build 链上。
 *   所以自测挪到本文件：`test-` 前缀不匹配 GATE_FILE_RE
 *   （/^(check|verify)-.*\.cjs$/），它是自测脚本、不是门禁，
 *   可以（也应该）接进 build 链 —— 每次构建都验证判据还活着。
 *
 *   仓库里已有同族惯例：scripts/test-gates-selfcheck.cjs、scripts/test-dataset-files-gate.cjs。
 *
 * 做法：把本地产物复制一份，用一个极小的静态服务器把它发出去，
 * 然后**逐个注入**各类缺陷，断言对应判据真的报红。
 *
 * 关键细节：副本里那些绝对 URL 指向的是 site.url（生产 origin），
 * 而夹具发在 127.0.0.1 上。真实部署是"发在**自己**的 origin 上"，
 * 所以自测也要复现这一点 → 复制后先把副本里的生产 origin 换成夹具 origin
 * （localize），再注入。少了这一步，基线就会因为"线上 origin 与本地期望
 * 不同"而假红——那正是本门禁最初踩的坑。
 *
 * 每档都断言**红因文案**（不只断言"有红因"）：判据红而不说人话，
 * 或者红因把两栏内容对调，跟没红是一类的坏。
 *
 * 怎么跑：node scripts/test-live-site.cjs
 * （build 链上由 npm run check:live-selftest 调用；需先有 _site/）
 *
 * ⚠️ 矩阵开始时会把产物**快照**一份，之后每档都从快照复制：
 *   产物目录会被**并发构建**清空（eleventy.config.js 在配置加载时就
 *   cleanOutputDir("_site")），"每档都从活的 _site 复制"在中途被清空时会
 *   崩成裸 ENOENT 栈 —— 判据崩了，不是判红了，报的还是个跟判据无关的错误。
 *   详见 main() 里的「快照」那段。
 */
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

const { runChecks, originOf } = require("./check-live-site.cjs");

const ROOT = path.resolve(__dirname, "..");
const SITE = process.env.SITE_DIR
  ? path.resolve(process.env.SITE_DIR)
  : path.join(ROOT, "_site");
/* 门禁源码本体 —— 判据级负对照要复制它、改副本。 */
const GATE_FILE = path.join(__dirname, "check-live-site.cjs");

/* ---------- 夹具用的极小静态服务器 ---------- */
/**
 * @param {string} rootDir 站点根
 * @param {object} [opts]
 *   · `opts.hsts` —— 缺省发 `strict-transport-security: max-age=31556952`
 *     （**照抄 GitHub Pages 的真实行为**）；传 `false` ⇒ 不发这个头；
 *     传字符串 ⇒ 发那个值（用来注入"有 HSTS 但 max-age 被降级"）。
 *   · `opts.contentType` —— 覆盖 content-type（用来注入"页面被当成下载"）。
 */
function startStaticServer(rootDir, opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
      if (p.endsWith("/")) p += "index.html";
      const file = path.join(rootDir, p);
      if (!file.startsWith(rootDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      const body = fs.readFileSync(file);
      res.statusCode = 200;
      res.setHeader(
        "content-type",
        o.contentType ||
          (file.endsWith(".html")
            ? "text/html; charset=utf-8"
            : file.endsWith(".xml")
              ? "application/xml; charset=utf-8"
              : "application/octet-stream")
      );
      /* HSTS：夹具站默认**带上**它（照抄 GitHub Pages 的真实行为）——
         否则基线档会被 L7 判红 ⇒ 注入档就证不了"那条红是 L7 判出来的"。 */
      if (o.hsts !== false) {
        res.setHeader("strict-transport-security", o.hsts || "max-age=31556952");
      }
      res.end(body);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.name.startsWith("._")) continue;
    const s = path.join(from, e.name);
    const d = path.join(to, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function eachFile(dir, fn) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) eachFile(p, fn);
    else fn(p);
  }
}

/** 数一个目录里有几个文件（读不到就返回 -1，不抛）。 */
function countFiles(dir) {
  let n = 0;
  try {
    eachFile(dir, () => n++);
  } catch {
    return -1;
  }
  return n;
}

/** 把副本里的生产 origin 换成夹具自己的 origin（模拟"发在自己的 origin 上"）。 */
function localize(dir, origin, prodOrigin) {
  let n = 0;
  eachFile(dir, (f) => {
    if (!/\.(html|xml|json|txt|md|rb)$/i.test(f)) return;
    const before = fs.readFileSync(f, "utf8");
    if (!before.includes(prodOrigin)) return;
    fs.writeFileSync(f, before.split(prodOrigin).join(origin));
    n++;
  });
  if (!n) throw new Error(`localize 没改到任何文件：副本里找不到生产 origin「${prodOrigin}」`);
  return n;
}

/** 注入必须真的落地：改完断言内容确实变了（否则"门禁没拦住"与"没注入"同形）。 */
function mutate(file, from, to) {
  const before = fs.readFileSync(file, "utf8");
  if (!before.includes(from)) {
    throw new Error(`注入锚点不存在：${file} 里找不到「${from}」`);
  }
  const after = before.replace(from, to);
  if (after === before) throw new Error(`注入没有改变文件：${file}`);
  fs.writeFileSync(file, after);
  /* 打印**被注入的那一行**（不是文件第一行）——"注入没落地"和"门禁没拦住"
     在输出上长得一模一样，不打印出来就分不清。 */
  const line = after.split("\n").find((l) => l.includes(to));
  console.log(`      · 注入：${path.basename(file)} :: ${(line || "").trim().slice(0, 160)}`);
}

/**
 * 把门禁源码复制一份、把某条判据**同行替换**掉，再 require 这份副本。
 *
 * 为什么不给门禁加「可卸开关」：
 *   加了开关就等于在生产环境里留了一个**能悄悄把判据关掉**的入口 ——
 *   那种开关必须真的被 fail() 消费，否则它就是一条旁路。
 *   复制一份源码再改，是「让判据当场不存在」而不是「让判据可被关掉」：
 *   仓库里那份门禁源码一行都没动，改的只是临时副本。
 *   ⇒ 副本上的判据被卸掉时，同一个夹具必须**转绿** ⇒ 证明那条红确实是它判出来的。
 */
function gateCopyDisabled(dir, name, from, to) {
  const src = fs.readFileSync(GATE_FILE, "utf8");
  if (!src.includes(from)) throw new Error(`门禁源码里找不到要卸掉的那一行：${from}`);
  const out = src.replace(from, to);
  if (out === src) throw new Error(`卸判据没有改变门禁源码：${from}`);
  const p = path.join(dir, name);
  fs.writeFileSync(p, out);
  console.log(`      · 卸判据：${name} :: ${from.trim()} → ${to.trim()}`);
  return require(p);
}

async function main() {
  if (!fs.existsSync(SITE)) {
    console.error(`注入矩阵失败：找不到产物目录 ${SITE}，请先运行 npm run build。`);
    process.exit(1);
  }
  let siteUrl = "";
  try {
    siteUrl = (require(path.join(ROOT, "src/_data/site.js")).url || "").replace(/\/+$/, "");
  } catch {
    /* 读不到就由下面的 prodOrigin 检查报出来 */
  }
  const prodOrigin = originOf(siteUrl);
  if (!prodOrigin) {
    console.error("注入矩阵失败：拿不到 site.url 的 origin（src/_data/site.js 读不到？）。");
    process.exit(1);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-live-selftest-"));
  const cases = [];

  /**
   * 快照：整个矩阵只认这一份。
   *
   * 为什么要快照（这是实测出来的，不是预想）：
   *   产物目录会被**并发构建**清空 —— eleventy.config.js 在**配置加载时**就调
   *   cleanOutputDir("_site")（构建开始即清空）。所以"每档都从活的 _site 复制"
   *   在中途被清空时会崩成裸 ENOENT 栈：判据**崩了**，不是判红了，
   *   报的还是一个跟判据毫无关系的错误。
   *   快照一次之后：
   *     ① 中途被清空 / 被重建都不影响矩阵（自测要证明的是"判据还能触发"，
   *        不是"此刻的产物是新的"）；
   *     ② "期望侧"与"发出去的那份"保证是同一份内容，不会自己跟自己错位。
   */
  const snap = path.join(tmp, "snapshot");
  try {
    copyTree(SITE, snap);
  } catch (e) {
    console.error(`注入矩阵失败：读不到产物目录 ${SITE}：${e.message}`);
    process.exit(1);
  }
  /* 矩阵要用的那几份产物必须都在。缺了就说明这份产物是残的
     （并发构建写到一半）——拿残产物跑矩阵，结论没有意义。 */
  const need = ["index.html", "feed.xml", "sitemap.xml", "papers/index.html"];
  const missing = need.filter((f) => !fs.existsSync(path.join(snap, f)));
  if (missing.length) {
    console.error(
      `注入矩阵失败：产物目录不完整，缺 ${missing.join("、")} —— ` +
        `多半是并发构建写到一半；先把一次 npm run build 跑完再跑本自测。`
    );
    process.exit(1);
  }
  const snapFiles = countFiles(snap);

  /**
   * 起一个夹具站，注入缺陷，跑一遍判据。
   * 顺序：从快照复制 → 起服务（拿到自己的 origin）→ localize → 注入 → 跑判据。
   * 服务器逐请求读盘，所以起服务之后再改文件也照样生效。
   * checker 缺省用真门禁；判据级负对照会传入一份「卸掉某条判据」的门禁副本。
   */
  const serve = async (mutateFn, label, checker, serverOpts, opts) => {
    const dir = path.join(tmp, label);
    copyTree(snap, dir);
    const server = await startStaticServer(dir, serverOpts);
    const origin = `http://127.0.0.1:${server.address().port}`;
    localize(dir, origin, prodOrigin);
    mutateFn(dir, origin);
    /* ⚠️ **默认把 L9 关掉**（`deploy: null`）：L9 是**联网判据**（查 GitHub 的
       deployments 接口），而这两 dozen 档夹具的落点是**站点的字节** ⇒ 让 L9 在
       每档里都发一次请求既慢又会干扰既有档位的断言（既有档位断言的是
       「零红因」/「剩下的红只有某一类」）。
       ⇒ L9 自己有单独四档（M20–M24），那里才显式注入部署记录。 */
    const r = await (checker || runChecks)(origin, snap, opts || { deploy: null });
    await new Promise((res) => server.close(res));
    return r;
  };

  /* 基准：原样发出去 → 应当全绿（证明这套判据不是空跑） */
  const green = await serve(() => {}, "green");
  cases.push(["M0 基线（原样部署）", green.problems.length === 0, green.problems.join(" | ") || "全绿"]);

  const m1 = await serve((d) => {
    fs.rmSync(path.join(d, "papers", "index.html"), { force: true });
    console.log("      · 注入：删掉 papers/index.html（线上少一条路由）");
  }, "m1");
  cases.push([
    "M1 线上缺 /papers/（部署没发全）",
    /* ⚠️ 这里**不能**断言「剩下的红只有 L1」：这份注入同时让 sitemap 里的
       /papers/ 变成不可达 ⇒ L3 也报一条（那是**另一个事实**：sitemap 指向的东西
       拿不到）。归属纯净要按**判据**判（每条红各自归属清晰），不是按「只红一条」。 */
    m1.problems.some((p) => p.startsWith("L1") && p.includes("/papers/")) &&
      m1.problems.every((p) => p.startsWith("L1") || p.startsWith("L3")),
    m1.problems.join(" | ") || "（无红因）",
  ]);

  const m2 = await serve((d, o) => {
    mutate(
      path.join(d, "index.html"),
      `<link rel="canonical" href="${o}/" />`,
      `<link rel="canonical" href="${o}/MeteoHub/" />`
    );
  }, "m2");
  cases.push([
    "M2 线上 canonical 指向旧前缀（路径漂移）",
    m2.problems.some((p) => p.startsWith("L2") && p.includes("路径与本地不一致")),
    m2.problems.join(" | ") || "（无红因）",
  ]);

  const m3 = await serve((d, o) => {
    mutate(
      path.join(d, "sitemap.xml"),
      `<loc>${o}/papers/</loc>`,
      `<loc>${o}/papers-does-not-exist/</loc>`
    );
  }, "m3");
  cases.push([
    "M3 线上 sitemap 指向 404（且 L4 的两栏方向不反）",
    m3.problems.some((p) => p.startsWith("L3") && p.includes("papers-does-not-exist")) &&
      m3.problems.some(
        (p) =>
          p.startsWith("L4") &&
          p.includes("本地有、线上没有 1 条（/papers/）") &&
          p.includes("线上有、本地没有 1 条（/papers-does-not-exist/）")
      ),
    m3.problems.join(" | ") || "（无红因）",
  ]);

  const m4 = await serve((d) => {
    const f = path.join(d, "index.html");
    const html = fs.readFileSync(f, "utf8");
    fs.writeFileSync(
      f,
      html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, "$1{ broken json,$3")
    );
    if (fs.readFileSync(f, "utf8") === html) throw new Error("JSON-LD 注入没落地");
    console.log("      · 注入：首页第一块 JSON-LD 换成坏 JSON");
  }, "m4");
  cases.push([
    "M4 线上 JSON-LD 坏掉",
    m4.problems.some((p) => p.startsWith("L5")),
    m4.problems.join(" | ") || "（无红因）",
  ]);

  const m5 = await serve((d) => {
    const f = path.join(d, "feed.xml");
    const xml = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, xml.replace(/<item>[\s\S]*?<\/item>/g, ""));
    if (fs.readFileSync(f, "utf8") === xml) throw new Error("feed 注入没落地");
    console.log("      · 注入：feed.xml 删掉全部 <item>");
  }, "m5");
  cases.push([
    "M5 线上 feed 没有条目",
    m5.problems.some((p) => p.startsWith("L6")),
    m5.problems.join(" | ") || "（无红因）",
  ]);

  const m6 = await serve((d, o) => {
    mutate(
      path.join(d, "index.html"),
      `<link rel="canonical" href="${o}/" />`,
      `<link rel="canonical" href="https://example.com/" />`
    );
  }, "m6");
  cases.push([
    "M6 线上 canonical 指向别的站（origin 维度）",
    m6.problems.some((p) => p.startsWith("L2") && p.includes("指向的不是本次部署的站")),
    m6.problems.join(" | ") || "（无红因）",
  ]);

  /* M7：og:image 漂移（发出去的口径里少了这一类）。
     注入只动 og:image 这一处 ⇒ 红因必须**只**是 og:image 的，
     混进 canonical / og:url / JSON-LD 的红就说明判据串了。 */
  const m7Inject = (d, o) => {
    mutate(
      path.join(d, "index.html"),
      `<meta property="og:image" content="${o}/assets/img/og/og-1200x630.jpg" />`,
      `<meta property="og:image" content="${o}/MeteoHub/assets/img/og/og-1200x630.jpg" />`
    );
  };
  const m7 = await serve(m7Inject, "m7");
  cases.push([
    "M7 线上 og:image 指向旧前缀（发出去的口径漂了）",
    m7.problems.some((p) => p.startsWith("L2") && p.includes("og:image")) &&
      /* ⚠️ 归属判断必须**按判据**做（`startsWith("L2")`）而不是按字样做：
         L8（内容逐字节比）的红因里会**摘一段上下文**出来，那段上下文里
         完全可能出现 "canonical" / "og:url" 这些字样 ⇒ 按字样判会误伤。 */
      m7.problems.every(
        (p) => !(p.startsWith("L2") && (p.includes("canonical") || p.includes("og:url") || p.includes("JSON-LD")))
      ),
    m7.problems.join(" | ") || "（无红因）",
  ]);

  /* M7b：判据级负对照 —— 把 og:image 那段判据从**门禁副本**里卸掉，
     同一夹具必须转绿 ⇒ 证明 M7 那条红确实是 og:image 判据判出来的。 */
  const noOg = gateCopyDisabled(
    tmp,
    "gate-no-ogimage.cjs",
    "    if (localOgs.length) {",
    "    if (false) {"
  );
  const m7b = await serve(m7Inject, "m7b", noOg.runChecks);
  cases.push([
    /* ⚠️ 这里**不能**断言"零红因"了：M7 的注入改的是页面里的字节 ⇒
       L8（内容逐字节比）**理应**也红 —— 那是另一条判据在正确地报同一件事。
       负对照要证明的是「**那条**红消失了」，不是「整个门禁不红了」。
       ⇒ 断言：og:image 那条 L2 红没了，且剩下的红**只有** L8（内容）这一类。 */
    "M7b 卸掉 og:image 判据后 M7 那条 og:image 的红消失（证明那条红是它判出来的）",
    !m7b.problems.some((p) => p.startsWith("L2") && p.includes("og:image")) &&
      m7b.problems.every((p) => p.startsWith("L8")),
    m7b.problems.join(" | ") || "全绿",
  ]);

  /* M8：JSON-LD 里的站内口径漂移（这一类原先完全没人看守）。 */
  const m8Inject = (d, o) => {
    mutate(
      path.join(d, "index.html"),
      `"url": "${o}/"`,
      `"url": "${o}/MeteoHub/"`
    );
  };
  const m8 = await serve(m8Inject, "m8");
  cases.push([
    "M8 线上 JSON-LD 的站内口径漂了（发出去的口径漂了）",
    m8.problems.some((p) => p.startsWith("L2") && p.includes("JSON-LD")) &&
      m8.problems.every(
        (p) => !(p.startsWith("L2") && (p.includes("og:image") || p.includes("canonical") || p.includes("og:url")))
      ),
    m8.problems.join(" | ") || "（无红因）",
  ]);

  /* M8b：判据级负对照 —— 卸掉 JSON-LD 站内口径那段判据 ⇒ 同一夹具转绿。 */
  const noJsonLd = gateCopyDisabled(
    tmp,
    "gate-no-jsonld.cjs",
    "    if (f.jsonLdSite && f.jsonLdSite.length) {",
    "    if (false) {"
  );
  const m8b = await serve(m8Inject, "m8b", noJsonLd.runChecks);
  cases.push([
    "M8b 卸掉 JSON-LD 站内口径判据后 M8 那条 JSON-LD 的红消失（证明那条红是它判出来的）",
    !m8b.problems.some((p) => p.startsWith("L2") && p.includes("JSON-LD")) &&
      m8b.problems.every((p) => p.startsWith("L8")),
    m8b.problems.join(" | ") || "全绿",
  ]);

  /* ---------- M9 / M10 / M11：线上响应头（L7） ----------
     这三档证明的是「此前每轮**手工 curl** 才能看到的那件事，现在有牙齿了」。
     M9 注入「线上没有 HSTS」（传输安全被降级），
     M10 注入「HSTS 在、但 max-age 被降级到 5 分钟」（"有 HSTS"不等于"有保障"），
     M11 是判据级负对照：卸掉 L7 判据 ⇒ M9 / M10 两份夹具都转绿。 */

  /* M9：线上首页**没有 HSTS** ⇒ L7 判红。 */
  const m9 = await serve(() => {}, "m9", null, { hsts: false });
  cases.push([
    "M9 线上首页没有 HSTS ⇒ L7 判红（传输安全被降级）",
    m9.problems.some((p) => p.startsWith("L7") && p.includes("HSTS")) &&
      m9.problems.every((p) => p.startsWith("L7")),
    m9.problems.join(" | ") || "（无红因）",
  ]);

  /* M10：HSTS 在、但 max-age 只有 5 分钟 ⇒ L7 判红。 */
  const m10 = await serve(() => {}, "m10", null, { hsts: "max-age=300" });
  cases.push([
    "M10 线上 HSTS 的 max-age 低于 1 年 ⇒ L7 判红（有 HSTS ≠ 有保障）",
    m10.problems.some((p) => p.startsWith("L7") && p.includes("max-age")) &&
      m10.problems.every((p) => p.startsWith("L7")),
    m10.problems.join(" | ") || "（无红因）",
  ]);

  /* M11：判据级负对照 —— 卸掉 L7 判据 ⇒ M9 / M10 两份夹具都转绿。 */
  const noL7 = gateCopyDisabled(
    tmp,
    "gate-no-l7.cjs",
    "  if (htmlLocal.length > 0 && live.size > 0) { // L7 起点（自测的负对照替换这一行）",
    "  if (false) { // L7 起点（自测的负对照替换这一行）"
  );
  const m11a = await serve(() => {}, "m11a", noL7.runChecks, { hsts: false });
  const m11b = await serve(() => {}, "m11b", noL7.runChecks, { hsts: "max-age=300" });
  cases.push([
    "M11 卸掉 L7 判据后 M9 / M10 两份夹具都转绿（证明那条红是 L7 判出来的）",
    m11a.problems.length === 0 && m11b.problems.length === 0,
    `无 HSTS：${m11a.problems.join(" | ") || "全绿"}；短 max-age：${m11b.problems.join(" | ") || "全绿"}`,
  ]);

  /* ---------- M12 – M19：线上产物的**内容**（L8） ----------
     前十一档守的全是**形状**（路由、口径、sitemap 路径集、JSON-LD 能否解析、响应头）。
     这一族守的是**内容**：线上发出去的字节，是不是基准产物的那份字节。
     实测依据（2026-11-15 场次）：线上部署停在 11-05，而 src/ 在 11-09 / 11-11 / 11-12
     有三次内容提交 ⇒ **线上正文落后三轮**，而 L1–L7 一条都不红。 */

  /* M12：线上正文与基准不同 ⇒ L8 判红，且红因点名那个文件。 */
  const m12Inject = (d) => {
    const f = path.join(d, "index.html");
    const before = fs.readFileSync(f, "utf8");
    const after = before.replace("Technical notes", "Technical notes (L8 注入)");
    if (after === before) throw new Error("正文注入没落地");
    fs.writeFileSync(f, after);
    console.log("      · 注入：index.html 正文里一处文字被改掉");
  };
  const m12 = await serve(m12Inject, "m12");
  cases.push([
    "M12 线上正文与基准不同 ⇒ L8 判红（红因点名那个文件）",
    m12.problems.some((p) => p.startsWith("L8") && p.includes("/")) &&
      m12.problems.every((p) => p.startsWith("L8")),
    m12.problems.join(" | ") || "（无红因）",
  ]);

  /* M13：线上**样式**与基准不同 ⇒ L8 判红（证明这条不是只查 HTML）。 */
  const m13 = await serve((d) => {
    const f = path.join(d, "assets", "css", "components.css");
    const before = fs.statSync(f).size;
    fs.appendFileSync(f, "\n/* L8 注入：样式内容不同 */\n");
    if (fs.statSync(f).size === before) throw new Error("CSS 注入没落地");
    console.log("      · 注入：components.css 末尾多一段注释");
  }, "m13");
  cases.push([
    "M13 线上 CSS 与基准不同 ⇒ L8 判红（不只查 HTML）",
    m13.problems.some((p) => p.startsWith("L8") && p.includes("components.css")) &&
      m13.problems.every((p) => p.startsWith("L8")),
    m13.problems.join(" | ") || "（无红因）",
  ]);

  /* M14：线上**二进制资源**与基准不同 ⇒ L8 判红（图片也要比）。 */
  const m14 = await serve((d) => {
    const f = path.join(d, "assets", "img", "og", "og-1200x630.jpg");
    const before = fs.statSync(f).size;
    fs.appendFileSync(f, Buffer.from([0x00, 0x01, 0x02, 0x03]));
    if (fs.statSync(f).size === before) throw new Error("图片注入没落地");
    console.log("      · 注入：og-1200x630.jpg 末尾多四个字节");
  }, "m14");
  cases.push([
    "M14 线上图片与基准不同 ⇒ L8 判红（二进制资源也比）",
    m14.problems.some((p) => p.startsWith("L8") && p.includes("og-1200x630")) &&
      m14.problems.every((p) => p.startsWith("L8")),
    m14.problems.join(" | ") || "（无红因）",
  ]);

  /* M15：只有 robots.txt 的**构建时刻**不同 ⇒ **不得判红**（那是每次构建都变的字段）。
     这一档是**防假红**的那一半：归一化过头会把真的漂移也抹掉，抹得不够则天天假红。 */
  const m15 = await serve((d) => {
    const f = path.join(d, "robots.txt");
    const before = fs.readFileSync(f, "utf8");
    const after = before.replace(
      /^# generated-at: .*$/m,
      "# generated-at: 1999-01-01T00:00:00.000Z"
    );
    if (after === before) throw new Error("robots 注入没落地");
    fs.writeFileSync(f, after);
    console.log("      · 注入：robots.txt 的构建时刻换成 1999 年");
  }, "m15");
  cases.push([
    "M15 只有 robots.txt 的构建时刻不同 ⇒ 不判红（构建时刻字段已归一化）",
    m15.problems.length === 0,
    m15.problems.join(" | ") || "全绿",
  ]);

  /* M16：只有 feed.xml 的 lastBuildDate 不同 ⇒ **不得判红**（同一个 buildStamp 的另一个出口）。 */
  const m16 = await serve((d) => {
    const f = path.join(d, "feed.xml");
    const before = fs.readFileSync(f, "utf8");
    const after = before.replace(
      /<lastBuildDate>[^<]*<\/lastBuildDate>/,
      "<lastBuildDate>Mon, 01 Jan 1990 00:00:00 GMT</lastBuildDate>"
    );
    if (after === before) throw new Error("feed 注入没落地");
    fs.writeFileSync(f, after);
    console.log("      · 注入：feed.xml 的 lastBuildDate 换成 1990 年");
  }, "m16");
  cases.push([
    "M16 只有 feed.xml 的 lastBuildDate 不同 ⇒ 不判红（构建时刻字段已归一化）",
    m16.problems.length === 0,
    m16.problems.join(" | ") || "全绿",
  ]);

  /* M17：只有 sitemap.xml 的 lastmod 不同 ⇒ **必须判红**。
     sitemap 的 lastmod 取的是**真实 git 提交时间** ⇒ 同一份源码构建两次逐字节相同
     ⇒ 它变了就是内容真的变了（或线上是旧版）⇒ 归一化名单里**没有**它，是故意的。 */
  const m17 = await serve((d) => {
    const f = path.join(d, "sitemap.xml");
    const before = fs.readFileSync(f, "utf8");
    const after = before.replace(
      /<lastmod>[^<]*<\/lastmod>/,
      "<lastmod>1990-01-01T00:00:00.000Z</lastmod>"
    );
    if (after === before) throw new Error("sitemap 注入没落地");
    fs.writeFileSync(f, after);
    console.log("      · 注入：sitemap.xml 的一条 lastmod 换成 1990 年");
  }, "m17");
  cases.push([
    "M17 只有 sitemap.xml 的 lastmod 不同 ⇒ 判红（sitemap 是确定性的，变了就是内容漂了）",
    m17.problems.some((p) => p.startsWith("L8") && p.includes("sitemap.xml")) &&
      m17.problems.every((p) => p.startsWith("L8")),
    m17.problems.join(" | ") || "（无红因）",
  ]);

  /* M18：基准产物为空 ⇒ L8「这一档不成立」 ⇒ 判红（防假绿：
     「没有可比的东西」绝不能被读成「线上没问题」）。 */
  const emptyDir = path.join(tmp, "empty-baseline");
  fs.mkdirSync(emptyDir, { recursive: true });
  const m18dir = path.join(tmp, "m18");
  copyTree(snap, m18dir);
  const m18server = await startStaticServer(m18dir);
  const m18origin = `http://127.0.0.1:${m18server.address().port}`;
  /* ⚠️ 这一档**必须**把 L9 关掉（`deploy: null`）：L9 是联网判据，
     不关的话它会去问 GitHub 的 deployments 接口，
     而本地 HEAD 与线上那次部署本来就不一致 ⇒ 多出一条与本档无关的红。 */
  const m18 = await runChecks(m18origin, emptyDir, { deploy: null });
  await new Promise((res) => m18server.close(res));
  cases.push([
    "M18 基准产物为空 ⇒ L8 判红「这一档不成立」（不是「线上没问题」）",
    m18.problems.length === 1 &&
      m18.problems[0].startsWith("L8") &&
      m18.problems[0].includes("不成立"),
    m18.problems.join(" | ") || "（无红因）",
  ]);

  /* M19：判据级负对照 —— 卸掉 L8 的比较 ⇒ M12 的同一夹具必须转绿。 */
  const noL8 = gateCopyDisabled(
    tmp,
    "gate-no-l8.cjs",
    "    let contentMismatches = findContentMismatches(local, live, { origins });",
    "    let contentMismatches = [];"
  );
  const m19 = await serve(m12Inject, "m19", noL8.runChecks);
  cases.push([
    "M19 卸掉 L8 判据后 M12 的同一夹具转绿（证明那条红是 L8 判出来的）",
    m19.problems.length === 0,
    m19.problems.join(" | ") || "全绿",
  ]);

  /* ---------- M20 – M24：线上这次部署对应的是哪个提交（L9） ----------
     前十九档守的是**站点的字节**（路由、口径、sitemap、JSON-LD、响应头、内容）。
     这一族守的是**版本**：线上跑的那一份，是哪个提交；本地比它**落后了几轮**。
     ⚠️ L9 是**联网判据**（要问 GitHub 的 deployments 接口）⇒ 这几档**不联网**：
        部署记录由 `opts.deploy` 注入，git 侧走**真仓**（本地 HEAD 与它的祖先）。 */

  /* 让门禁一定找得到本仓（否则它从 cwd 往上找 .git，行为取决于跑它时人在哪）。 */
  const GIT_DIR = process.env.LIVE_GIT_DIR || ROOT;
  const gitOut = (args) => {
    try {
      return require("child_process")
        .execFileSync("git", ["-C", GIT_DIR, ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        })
        .trim();
    } catch {
      return null;
    }
  };
  const HEAD_SHA = gitOut(["rev-parse", "HEAD"]);
  const ANCESTOR_SHA = gitOut(["rev-parse", "HEAD~3"]);
  if (!HEAD_SHA || !ANCESTOR_SHA) {
    console.error(
      "注入矩阵失败：读不到本仓的 HEAD/HEAD~3（L9 的夹具需要真仓的提交历史）。"
    );
    process.exit(1);
  }
  /* 祖先与 HEAD 之间到底有几个提交、src/ 变了几个文件 —— 由 git 说了算，
     断言时用**算出来的数**，不写死（写死就会随仓库长大而失效）。 */
  const BEHIND = Number(gitOut(["rev-list", "--count", `${ANCESTOR_SHA}..${HEAD_SHA}`]));
  const SRC_CHANGED = (
    gitOut(["diff", "--name-only", `${ANCESTOR_SHA}..${HEAD_SHA}`, "--", "src/"]) || ""
  )
    .split("\n")
    .filter(Boolean).length;
  const deployOf = (sha) => async () => ({
    ok: true,
    sha,
    createdAt: "2026-11-05T15:49:05Z",
    statusesUrl: "",
  });

  /* M20：线上部署的就是本地 HEAD ⇒ 不红，且必须留**正向确认**。 */
  const m20 = await serve(() => {}, "m20", null, null, { deploy: deployOf(HEAD_SHA) });
  cases.push([
    "M20 线上部署的提交 == 本地 HEAD ⇒ 不红（并留正向确认）",
    m20.problems.length === 0 && m20.notes.some((n) => n.startsWith("L9") && n.includes("同步")),
    m20.problems.join(" | ") || "（无红因）",
  ]);

  /* M21：线上部署的是 HEAD 的祖先 ⇒ 判红，且红因要写清「落后几轮」。 */
  const m21 = await serve(() => {}, "m21", null, null, { deploy: deployOf(ANCESTOR_SHA) });
  cases.push([
    "M21 线上部署的提交落后本地 HEAD ⇒ L9 判红（红因写明落后几轮、src/ 变了几个文件）",
    m21.problems.some(
      (p) =>
        p.startsWith("L9") &&
        p.includes(`落后 ${BEHIND} 个提交`) &&
        p.includes(`src/ 变了 **${SRC_CHANGED}** 个文件`)
    ) &&
      m21.problems.every((p) => p.startsWith("L9")),
    m21.problems.join(" | ") || "（无红因）",
  ]);

  /* M22：接口取不到 ⇒ 判「这一档不成立」，**不判红**（尺子没量到 ≠ 线上有问题）。 */
  const m22 = await serve(() => {}, "m22", null, null, {
    deploy: async () => ({ ok: false, reason: "测试：接口取不到" }),
  });
  cases.push([
    "M22 部署接口取不到 ⇒ L9 判「这一档不成立」（不判红，也不装作没问题）",
    m22.problems.length === 0 &&
      m22.notes.some((n) => n.startsWith("L9") && n.includes("不成立")),
    m22.problems.join(" | ") || "（无红因）",
  ]);

  /* M23：部署的提交不在本仓历史里（站点改由别的仓发布）⇒ 同样「不成立」。 */
  const m23 = await serve(() => {}, "m23", null, null, {
    deploy: deployOf("0".repeat(40)),
  });
  cases.push([
    "M23 部署的提交不在本仓历史里 ⇒ L9 判「这一档不成立」（不判红）",
    m23.problems.length === 0 &&
      m23.notes.some((n) => n.startsWith("L9") && n.includes("不成立")),
    m23.problems.join(" | ") || "（无红因）",
  ]);

  /* M24：判据级负对照 —— 卸掉 L9 ⇒ M21 的同一夹具必须转绿。 */
  const noL9 = gateCopyDisabled(
    tmp,
    "gate-no-l9.cjs",
    "  const l9 = await evaluateDeployLag(opts);",
    "  const l9 = { problems: [], notes: [], verdict: { state: \"unknown\" } };"
  );
  const m24 = await serve(() => {}, "m24", noL9.runChecks, null, {
    deploy: deployOf(ANCESTOR_SHA),
  });
  cases.push([
    "M24 卸掉 L9 判据后 M21 的同一夹具转绿（证明那条红是 L9 判出来的）",
    m24.problems.length === 0,
    m24.problems.join(" | ") || "全绿",
  ]);

  console.log("线上核查门禁 · 本地注入矩阵：\n");
  let bad = 0;
  for (const [label, ok, detail] of cases) {
    console.log(`  ${ok ? "✓" : "✗"} ${label}`);
    if (!ok) {
      bad++;
      console.log(`      → 期望触发，未触发。红因：${detail}`);
    }
  }
  /* 运行期间产物目录变了（多半是并发的另一次构建清了又写）→ 说清楚：
     本次矩阵的结论只对开始时的那份快照成立，别把它读成"此刻产物是新的"。 */
  const nowFiles = countFiles(SITE);
  if (nowFiles !== snapFiles) {
    console.log(
      `  · 运行期间产物目录 ${SITE} 发生变化（${snapFiles} → ${nowFiles} 个文件）：` +
        `多半是并发的另一次构建。本次矩阵的结论只对开始时的快照成立。`
    );
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  if (bad) {
    console.error(`\n注入矩阵失败：${bad} 档没有按预期触发。\n`);
    process.exit(1);
  }
  console.log(`\n注入矩阵通过：${cases.length} 档全部按预期触发。\n`);
}

main();
