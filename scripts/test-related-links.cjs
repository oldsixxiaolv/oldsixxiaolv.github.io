#!/usr/bin/env node
/**
 * 门禁 RL1–RL7（scripts/check-related-links.cjs）的本地夹具自测
 * —— 注入矩阵 + 判据级负对照。
 *
 * 这个自测要证明两件事，缺一不可：
 *   ① 门禁**能变红** —— 每条判据各有一档注入，让它真的报出来；
 *   ② 门禁**红得准** —— 只断言「注入能变红」不够，那只说明门禁**有反应**，
 *      不说明红因来自**那一条判据**。所以对每条判据再补一档**负对照**：
 *      用环境变量 `RLn_ON=0` 把那一条判据**整体**关掉之后，
 *      对应的注入必须**转绿**，才能证明红因确实是这一条判据判出来的。
 *      （负对照用环境变量、**不改门禁源码** —— 理由见 NEUTERS 处的注释。）
 *
 * 夹具站是**真实产物 + 真实源码的副本**：
 *   · 产物（_site 的全部 HTML）—— 门禁判的是产物里的关联块；
 *   · 源（src/content/blog 的文章 front matter + src/_data/site.js）
 *     —— 门禁要从**源**取声明与标题（只看产物的话，「声明了却没渲染」看不见）；
 *   · 门禁副本放在夹具的 scripts/ 下 ⇒ 门禁自己的 ROOT 落到夹具根，
 *     它读到的产物、源码、package.json 全部是夹具自己的东西。
 * ⚠️ 全程**不动仓库里的任何文件** —— 注入必须在副本上做。
 *
 * 档位：
 *   L0 基线（原样）                       → 必须**全绿**（证明这套判据不是空跑）
 *   L1 源里的键拼错                        → RL1（+ RL2：声明与产物自然对不上）
 *   L2 产物上笔记页的关联块整块没了        → RL2（+ RL3：论文页那边成了单边）
 *   L3 论文页不链回那篇笔记                → RL3
 *   L4 笔记页链到一个不存在的论文页        → RL4（+ RL3：那一页没有关联块）
 *   L5 声明与关联块全没了                  → RL5（覆盖度自证）
 *   L6 关联块里的链接文字不写清指向        → RL6
 *   L7 扫描器坏了（只认双引号）            → RL7（扫描器自证）
 *   LC1–LC7 逐条关掉 RL1–RL7（环境变量）   → 对应红因消失、门禁转绿
 *
 * 用法：node scripts/test-related-links.cjs
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(__dirname, "check-related-links.cjs");
const REAL_SITE = path.join(ROOT, "_site");
const REAL_SRC = path.join(ROOT, "src");

/** 站内唯一那篇笔记的 slug（声明了 relatedPaper 的那一篇）。 */
const BLOG_SLUG = "trmm-stage-dependent-lightning";
/** 站内唯一那篇论文的 URL 段。 */
const PAPER_SLUG = "trmm-thunderstorm-stages";

if (!fs.existsSync(REAL_SITE)) {
  console.error(
    `互链门禁自测失败：找不到产物目录 ${REAL_SITE} —— 夹具站的基线要靠它，先跑一次 npm run build。`
  );
  process.exit(1);
}

/* ---------------- 读基线 ---------------- */

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

const siteFiles = listFiles(REAL_SITE).filter((f) => f.endsWith(".html"));
if (!siteFiles.length) {
  console.error("互链门禁自测失败：产物目录里一个 HTML 都没有。");
  process.exit(1);
}
const siteHtml = new Map();
for (const rel of siteFiles) siteHtml.set(rel, fs.readFileSync(path.join(REAL_SITE, rel), "utf8"));

const blogDir = path.join(REAL_SRC, "content", "blog");
const blogFiles = fs.existsSync(blogDir)
  ? fs
      .readdirSync(blogDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => ({ slug: e.name, text: fs.readFileSync(path.join(blogDir, e.name, "index.md"), "utf8") }))
  : [];
if (!blogFiles.length) {
  console.error("互链门禁自测失败：src/content/blog 下没有文章。");
  process.exit(1);
}

/** 夹具里必须存在的、门禁会读到的东西。 */
const EXTRA_FILES = [
  ["_data/site.js", path.join(REAL_SRC, "_data", "site.js")],
  ["eleventy-draft.cjs", path.join(REAL_SRC, "eleventy-draft.cjs")],
];

/* ---------------- 失败累积 ---------------- */

const failures = [];
let pass = 0;
let failCount = 0;

function bail(msg) {
  console.error(`互链门禁自测中止：${msg}`);
  if (failures.length) {
    console.error(`中止前已累积 ${failures.length} 条未通过明细：`);
    failures.forEach((f) => console.error(`  ✗ ${f}\n`));
  }
  process.exit(1);
}

/* ---------------- 夹具 ---------------- */

/**
 * 造一个夹具站。
 * mutate(world) 可以改 world 里的产物 HTML 与文章 front matter；
 * gateMutate(src) 可以改门禁副本的源码（用来制造「扫描器坏了」那种坏跑）。
 */
function buildFixture(mutate, gateMutate) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mh-relinks-"));

  // 产物
  for (const [rel, text] of siteHtml) {
    const out = path.join(root, "_site", rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, text);
  }
  // 源：文章 front matter
  for (const b of blogFiles) {
    const out = path.join(root, "src", "content", "blog", b.slug, "index.md");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, b.text);
  }
  // 源：论文数据与其依赖
  for (const [rel, from] of EXTRA_FILES) {
    const out = path.join(root, "src", rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(from, out);
  }
  // 身份清单（site.js require 它）
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts", "lib", "identity.cjs"), path.join(root, "scripts", "lib", "identity.cjs"));
  // package.json（build 链里必须有本门禁 —— RL5 会核）
  fs.copyFileSync(path.join(ROOT, "package.json"), path.join(root, "package.json"));
  // 门禁副本
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  let gateSrc = fs.readFileSync(GATE, "utf8");
  if (gateMutate) gateSrc = gateMutate(gateSrc);
  const gatePath = path.join(root, "scripts", "check-related-links.cjs");
  fs.writeFileSync(gatePath, gateSrc);

  // 注入
  if (mutate) {
    const world = {
      site: new Map(siteHtml),
      blog: new Map(blogFiles.map((b) => [b.slug, b.text])),
      root,
    };
    const next = mutate(world);
    if (!next) throw new Error("注入没有改动任何内容 —— 锚点不存在，这一档是坏跑");
    for (const [rel, text] of next.site || []) {
      fs.writeFileSync(path.join(root, "_site", rel), text);
    }
    for (const [slug, text] of next.blog || []) {
      fs.writeFileSync(path.join(root, "src", "content", "blog", slug, "index.md"), text);
    }
  }
  return { root, gatePath };
}

/* ---------------- 跑门禁 ---------------- */

/** 从门禁输出里解析红因判据号（门禁每条红因都带 `[RLn]` 标记）。 */
function causesOf(stderr) {
  const causes = new Set();
  const unknown = [];
  for (const line of stderr.split("\n")) {
    const m = line.match(/^\s*✗\s(.*)$/);
    if (!m) continue;
    const id = /\b(RL\d+)\b/.exec(m[1]);
    if (id) causes.add(id[1]);
    else unknown.push(m[1]);
  }
  return { causes: [...causes].sort(), unknown };
}

function runCase(mutate, gateMutate, env) {
  let fixture;
  try {
    fixture = buildFixture(mutate, gateMutate);
  } catch (e) {
    return { crashed: true, err: `夹具搭不起来：${e.message}`, causes: [], unknown: [] };
  }
  const r = spawnSync(process.execPath, [fixture.gatePath], {
    env: { ...process.env, ...(env || {}) },
    encoding: "utf8",
  });
  const err = r.stderr || "";
  const { causes, unknown } = causesOf(err);
  const crashed =
    /SyntaxError|ReferenceError|TypeError|Node\.js v/.test(err) ||
    (r.status !== 0 && r.status !== 1);
  fs.rmSync(fixture.root, { recursive: true, force: true });
  return { code: r.status, err, causes, unknown, crashed };
}

function keyOf(set) {
  return set.length ? set.join(" + ") : "（无红因）";
}

/* ---------------- 注入工具 ---------------- */

/** 在 HTML 里替换第一个匹配到的片段；找不到就抛（坏跑必须当场暴露）。 */
function replaceOnce(text, re, to, what) {
  if (!re.test(text)) throw new Error(`注入锚点不存在：${what}`);
  return text.replace(re, to);
}

/**
 * 只在**关联块**这一段里替换一次。
 *
 * ⚠️ 为什么不直接 replaceOnce(整页)：整页里**同名的东西不止一处** ——
 *   ① 论文标题在**正文**与 **JSON-LD** 里都出现（正文那份在关联块之前）；
 *   ② 指向论文页的 href 在**正文**里也有一处（同样比关联块靠前）。
 *   在整页上替换 ⇒ 改到的是**正文里那一处** ⇒ 关联块纹丝不动 ⇒
 *   判据当然不会红 ⇒ 那一档就成了**假绿**（而且是「静默」的假绿：
 *   注入看起来成功了，门禁也确实跑了，只是断的不是该断的地方）。
 *   所以替换必须**锁在关联块内**。
 */
function replaceInBlock(text, re, to, what) {
  const blockRe = /<aside class="detail__related"[\s\S]*?<\/aside>/;
  const m = text.match(blockRe);
  if (!m) throw new Error(`注入锚点不存在：${what}（找不到关联块）`);
  const block = m[0];
  if (!re.test(block)) throw new Error(`注入锚点不存在：${what}（关联块里没有匹配）`);
  return text.replace(block, block.replace(re, to));
}

/** 产物里那一页的相对路径。 */
const BLOG_PAGE = path.join("blog", BLOG_SLUG, "index.html");
const PAPER_PAGE = path.join("papers", PAPER_SLUG, "index.html");

/* ---------------- 注入档 ---------------- */

const CASES = [
  { id: "L0", label: "基线（原样）", expect: "green", criterion: null },

  // L1：源里的键拼错 —— 真实形态（拼错 ⇒ 模板取不到 ⇒ 那一栏静默不渲染）
  { id: "L1", label: "源里的 relatedPaper 键拼错", expect: "red", causes: ["RL1", "RL2"], criterion: "RL1",
    apply: (w) => {
      const md = w.blog.get(BLOG_SLUG);
      return {
        blog: [[BLOG_SLUG, replaceOnce(md, /^relatedPaper:.*$/m, "relatedPaper: trmm-stage", "源里的 relatedPaper")]],
      };
    } },

  // L2：产物上笔记页的关联块整块没了（源里还声明着）⇒ 声明与产物对不上
  { id: "L2", label: "产物上笔记页的关联块整块没了", expect: "red", causes: ["RL2", "RL3"], criterion: "RL2",
    apply: (w) => {
      const html = w.site.get(BLOG_PAGE);
      return {
        site: [[BLOG_PAGE, replaceOnce(html, /<aside class="detail__related"[\s\S]*?<\/aside>/, "", "笔记页的关联块")]],
      };
    } },

  // L3：论文页不链回那篇笔记（链接去掉，标题文字留着 ⇒ 不连坐 RL6）
  { id: "L3", label: "论文页不链回那篇笔记", expect: "red", causes: ["RL3"], criterion: "RL3",
    apply: (w) => {
      const html = w.site.get(PAPER_PAGE);
      const re = new RegExp(`<li><a href="[^"]*blog/${BLOG_SLUG}/">([^<]*)</a></li>`);
      return {
        site: [[PAPER_PAGE, replaceOnce(html, re, "<li>$1</li>", "论文页里链回笔记的那一条")]],
      };
    } },

  // L4：笔记页链到一个不存在的论文页
  { id: "L4", label: "笔记页链到一个不存在的论文页", expect: "red", causes: ["RL3", "RL4"], criterion: "RL4",
    apply: (w) => {
      const html = w.site.get(BLOG_PAGE);
      return {
        site: [[BLOG_PAGE, replaceInBlock(html, /href="[^"]*papers\/[^/"]+\/"/, 'href="../../papers/no-such-paper/"', "笔记页关联块里指向论文页的链接")]],
      };
    } },

  // L5：声明与关联块全没了 ⇒ 覆盖度自证
  { id: "L5", label: "声明与关联块全没了（机制空转）", expect: "red", causes: ["RL5"], criterion: "RL5",
    apply: (w) => {
      const md = w.blog.get(BLOG_SLUG);
      const blogHtml = w.site.get(BLOG_PAGE);
      const paperHtml = w.site.get(PAPER_PAGE);
      return {
        blog: [[BLOG_SLUG, replaceOnce(md, /^relatedPaper:.*$/m, "", "源里的 relatedPaper")]],
        site: [
          [BLOG_PAGE, replaceOnce(blogHtml, /<aside class="detail__related"[\s\S]*?<\/aside>/, "", "笔记页的关联块")],
          [PAPER_PAGE, replaceOnce(paperHtml, /<section class="paper-related"[\s\S]*?<\/section>/, "", "论文页的关联块")],
        ],
      };
    } },

  // L6：关联块里的链接文字不写清指向
  { id: "L6", label: "关联块里的链接文字不写清指向", expect: "red", causes: ["RL6"], criterion: "RL6",
    apply: (w) => {
      const html = w.site.get(BLOG_PAGE);
      const site = require(path.join(ROOT, "src", "_data", "site.js"));
      const title = (site.publications.find((p) => p.key === "trmm-stages") || {}).title;
      if (!title) throw new Error("取不到论文标题 —— 注入前提不成立");
      return {
        site: [[BLOG_PAGE, replaceInBlock(html, new RegExp(escapeRe(title)), "Read more", "关联块里的论文标题")]],
      };
    } },

  // L7：扫描器坏了（只认双引号）⇒ 只有 RL7 的扫描器自证看得见
  { id: "L7", label: "扫描器坏了（只认双引号）", expect: "red", causes: ["RL7"], criterion: "RL7",
    gateMutate: (src) => {
      const from = `/data-related-paper\\s*=\\s*(?:"([^"]*)"|'([^']*)')/g`;
      const to = `/data-related-paper\\s*=\\s*"([^"]*)"/g`;
      if (src.split(from).length - 1 !== 1) {
        throw new Error("门禁里属性正则的写法变了 —— L7 这一档的注入锚点对不上");
      }
      return src.split(from).join(to);
    } },
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/* ---------------- 判据级负对照 ---------------- */

/**
 * 判据级负对照：用**环境变量**把某一条判据整体关掉。
 *
 * ⚠️ 早先这里是**改门禁源码**（把 `if (RLn_ON) {` 换成 `if (false) {`），
 *    那条路有三个毛病（本轮实测撞上了前两个）：
 *    ① **脆** —— 门禁源码里 `if (RLn_ON) {` 一旦出现**两次**
 *       （例如 RL7 的「判定路径自证」也要按同一条判据的开关走），
 *       替换就命中多处 ⇒ 负对照自己先炸（「替换目标命中 2 次」）；
 *    ② **错** —— 源码改写改的是**那一段代码**，门禁里 `RLn_ON` 这个
 *       **常量仍然是 true** ⇒ 门禁里**按同一个常量**做判断的其他地方
 *       （RL7 的自证块）**不会跟着关** ⇒ 负对照档位里冒出一条**假的 RL7 红**
 *       ⇒ 「红因归属纯净」被负对照自己破坏；
 *    ③ 它**要动门禁源码副本**，多一份「副本与原件只差那一行」的责任。
 *    环境变量这条路把判据**整体**关掉（常量与代码段同时失效），
 *    语义更干净，而且**一个字节都不碰门禁源码**。
 *    （门禁里的 `RLn_ON` 本来就是为这件事准备的 —— 见门禁头部的环境变量说明。）
 */
const NEUTERS = [
  { id: "LC1", label: "卸掉 RL1 的「键必须真实存在」判定", base: "L1", drop: "RL1", switch: "RL1" },
  { id: "LC2", label: "卸掉 RL2 的「声明与产物必须对上」判定", base: "L2", drop: "RL2", switch: "RL2" },
  { id: "LC3", label: "卸掉 RL3 的「双向对称」判定", base: "L3", drop: "RL3", switch: "RL3" },
  { id: "LC4", label: "卸掉 RL4 的「链接必须可达」判定", base: "L4", drop: "RL4", switch: "RL4" },
  { id: "LC5", label: "卸掉 RL5 的「覆盖度自证」判定", base: "L5", drop: "RL5", switch: "RL5" },
  { id: "LC6", label: "卸掉 RL6 的「链接文字必须写清指向」判定", base: "L6", drop: "RL6", switch: "RL6" },
  { id: "LC7", label: "卸掉 RL7 的「扫描器自证」判定", base: "L7", drop: "RL7", switch: "RL7" },
];

/* ---------------- 跑全部档位 ---------------- */

console.log("站内笔记 ↔ 论文互链门禁 · 本地注入矩阵：\n");

for (const c of CASES) {
  let r;
  try {
    r = runCase(c.apply || null, c.gateMutate || null);
  } catch (e) {
    failCount++;
    failures.push(`${c.id} ${c.label}：注入本身坏了：${e.message}`);
    console.log(`  ✗ ${c.id} ${c.label} → 注入本身坏了`);
    continue;
  }
  if (r.crashed) {
    failCount++;
    failures.push(`${c.id} ${c.label}：门禁崩了（不是判红，是脚本炸了）\n${r.err.trim()}`);
    console.log(`  ✗ ${c.id} ${c.label} → 门禁崩溃`);
    continue;
  }
  if (r.unknown.length) {
    failCount++;
    failures.push(
      `${c.id} ${c.label}：有一条红因落不进任何判据（没有 [RLn] 标记）\n${r.unknown.join("\n")}\n${r.err.trim()}`
    );
    console.log(`  ✗ ${c.id} ${c.label} → 红因没有判据标记`);
    continue;
  }
  if (c.expect === "green") {
    if (r.code !== 0 || r.causes.length) {
      failCount++;
      failures.push(`${c.id} ${c.label}：期望判绿，实际 exit ${r.code}，红因 ${keyOf(r.causes)}\n${r.err.trim()}`);
      console.log(`  ✗ ${c.id} ${c.label} → 实际判红（不符合预期）`);
      continue;
    }
  } else {
    const want = (c.causes || []).slice().sort();
    if (r.code !== 1) {
      failCount++;
      failures.push(
        `${c.id} ${c.label}：期望 exit 1，实际 exit ${r.code}（期望红因判据：${keyOf(want)}）\n${r.err.trim()}`
      );
      console.log(`  ✗ ${c.id} ${c.label} → 未按预期判红（exit ${r.code}）`);
      continue;
    }
    if (keyOf(want) !== keyOf(r.causes)) {
      failCount++;
      failures.push(
        `${c.id} ${c.label}：红因判据集合应为 ${keyOf(want)}，实际 ${keyOf(r.causes)}\n${r.err.trim()}`
      );
      console.log(`  ✗ ${c.id} ${c.label} → 红因集合不符`);
      continue;
    }
  }
  pass++;
  const detail = c.expect === "green" ? "判绿" : `判红且红因集合恰为 ${keyOf(r.causes)}`;
  console.log(`  ✓ ${c.id} ${c.label} → ${detail}（符合预期）`);
}

/* ---------------- 判据级负对照 ---------------- */

for (const nc of NEUTERS) {
  const base = CASES.find((x) => x.id === nc.base);
  if (!base) bail(`负对照 ${nc.id} 引用的基线档 ${nc.base} 不存在。`);

  /* 门禁必须真的读这个环境变量 —— 否则「关掉判据」是假的，
   * 负对照只会在「红因集合不符」上失败，看不出是**开关没接上**。 */
  const gateText = fs.readFileSync(GATE, "utf8");
  if (!gateText.includes(`process.env.${nc.switch}_ON`)) {
    bail(
      `负对照 ${nc.id}：门禁没有读 ${nc.switch}_ON 环境变量 —— ` +
        `判据开关没接上，负对照无从谈起。`
    );
  }

  /* 负对照跑的是「门禁副本」：LC7 的基线档 L7 还要带上它自己的扫描器坏跑。
   * 判据本身用环境变量关掉（RLn_ON=0），**不改门禁源码**。 */
  const env = { [nc.switch + "_ON"]: "0" };

  let r;
  try {
    r = runCase(base.apply || null, base.gateMutate || null, env);
  } catch (e) {
    failCount++;
    failures.push(`${nc.id} ${nc.label}：注入本身坏了：${e.message}`);
    console.log(`  ✗ ${nc.id} ${nc.label} → 注入本身坏了`);
    continue;
  }

  const want = (base.causes || []).filter((x) => x !== nc.drop).sort();
  if (r.crashed || r.unknown.length) {
    failCount++;
    failures.push(`${nc.id} ${nc.label}：门禁崩了或红因没有判据标记\n${r.err.trim()}`);
    console.log(`  ✗ ${nc.id} ${nc.label} → 门禁崩溃 / 红因无标记`);
    continue;
  }
  if (keyOf(want) !== keyOf(r.causes)) {
    failCount++;
    failures.push(
      `${nc.id} ${nc.label}：卸掉「${nc.drop}」后红因集合应为 ${keyOf(want)}，实际 ${keyOf(r.causes)}\n${r.err.trim()}`
    );
    console.log(`  ✗ ${nc.id} ${nc.label} → 卸判据后红因集合不符`);
    continue;
  }
  if (!want.length && r.code !== 0) {
    failCount++;
    failures.push(`${nc.id} ${nc.label}：卸掉「${nc.drop}」后应判绿，实际 exit ${r.code}\n${r.err.trim()}`);
    console.log(`  ✗ ${nc.id} ${c.label} → 卸判据后未转绿`);
    continue;
  }
  pass++;
  console.log(
    `  ✓ ${nc.id} ${nc.label} → 卸掉该判据后「${nc.drop}」的红因消失，其余 ${keyOf(want)}（符合预期）`
  );
}

/* ---------------- 覆盖度自证 ----------------
   门禁每加一条判据，本自测就必须补一档 —— 否则新判据的「能不能变红」没人证明。
   判据清单是**静态登记**的（不动态生成）：动态登记的话，门禁新加判据时
   它连同自己的比较点一起消失 ⇒ 覆盖度自证反而判绿。 */
const CRITERIA = ["RL1", "RL2", "RL3", "RL4", "RL5", "RL6", "RL7"];

const covered = new Set();
for (const c of CASES) if (c.criterion) covered.add(c.criterion);
const missing = CRITERIA.filter((id) => !covered.has(id));
if (missing.length) {
  failCount++;
  failures.push(
    `覆盖度自证：门禁判据 ${missing.join("、")} 没有对应的注入档 —— ` +
      `门禁新加了判据，本自测必须补一档（否则新判据「能不能变红」没人证明）。`
  );
  console.log(`  ✗ 覆盖度自证：${missing.join("、")} 没有对应的注入档`);
}

/* 反向：门禁源码里出现的判据开关必须与静态清单**完全对齐**（两个方向都查）。 */
const gateSrc = fs.readFileSync(GATE, "utf8");
const gateCriteria = new Set();
for (const m of gateSrc.matchAll(/if \((RL\d+)_ON\) \{/g)) gateCriteria.add(m[1]);
const gateOnly = [...gateCriteria].filter((id) => !CRITERIA.includes(id));
const listOnly = CRITERIA.filter((id) => !gateCriteria.has(id));
if (gateOnly.length || listOnly.length) {
  failCount++;
  failures.push(
    `覆盖度自证：门禁里多出的判据 ${gateOnly.join("、") || "（无）"}、` +
      `清单里多出的判据 ${listOnly.join("、") || "（无）"} —— 两侧对不齐。`
  );
  console.log("  ✗ 覆盖度自证：门禁判据与静态清单对不齐");
}

/* 每条判据的负对照必须齐（少一档 ⇒ 那条判据的「红因归属」没人证明）。 */
const neutered = new Set(NEUTERS.map((n) => n.drop));
const missingNc = CRITERIA.filter((id) => !neutered.has(id));
if (missingNc.length) {
  failCount++;
  failures.push(
    `覆盖度自证：判据 ${missingNc.join("、")} 没有对应的判据级负对照 —— ` +
      `「红因确实来自这一条判据」没人证明。`
  );
  console.log(`  ✗ 覆盖度自证：${missingNc.join("、")} 没有判据级负对照`);
}

/* 门禁原件必须逐字节未变（注入与负对照改的都是副本）。 */
if (fs.readFileSync(GATE, "utf8") !== gateSrc) {
  failCount++;
  failures.push("门禁原件被改了 —— 自测只许改副本，原件必须逐字节未变。");
  console.log("  ✗ 门禁原件被改了");
}

/* ---------------- 汇总 ---------------- */

if (failCount) {
  console.error(`\n互链门禁自测：${failCount} 档未通过。`);
  failures.forEach((f) => console.error(`  ✗ ${f}\n`));
  process.exit(1);
}
console.log(
  `\n互链门禁自测：${pass} 档全部符合预期` +
    `（L0 判绿 · 其余注入档判红且红因判据集合完全相等 · ` +
    `${NEUTERS.length} 档判据级负对照全部转绿），` +
    `覆盖门禁全部 ${CRITERIA.length} 条判据（${CRITERIA.join("、")}）。`
);
