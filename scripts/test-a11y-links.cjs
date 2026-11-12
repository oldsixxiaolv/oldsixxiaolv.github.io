#!/usr/bin/env node
/**
 * 门禁 A2（scripts/check-a11y.cjs）里「**外链样式表怎么解析**」那一格的夹具自测。
 *
 * 这一格为什么值得单开一个自测（一次具体的实测，不是假想）：
 *   A2 判的是「正文容器里的链接必须有下划线」（WCAG 1.4.1：不能只靠颜色区分）。
 *   它的产物级判据要读**那一页真正会加载的 CSS**：
 *     页内 `<style>` 块 ＋ 外链 `<link rel=stylesheet>` 指向的那些文件。
 *   而门禁解析外链 href 的那几行，**曾经**是按**站点根**解析的：
 *       path.join(SITE, href.replace(/^\.?\//, ""))
 *   本站的页面 URL 带 baseURL 前缀 ⇒ 嵌套页（`/blog/`、`/papers/<slug>/`）的
 *   href 分别是 `../assets/css/…` 与 `../../assets/css/…` ⇒ 按站点根解析会解到
 *   **`_site` 之外的一个根本不存在的路径** ⇒ 那一份 CSS 被**静默丢掉**。
 *   ⇒ 嵌套页上，A2 的产物级判据**只看得见页内 `<style>` 块**（base.css 内联的那份）
 *      —— **外链 CSS 里的规则一条都看不见**。
 *   ⇒ 而这几行"看起来在跑"的判据给出的是**很确定的绿**：
 *      「看不清」被当成「没问题」—— 一条看不见的判据比没有判据更坏。
 *   ⚠️ 这个洞**藏了很久**：早先那 5 个正文容器的下划线规则都住在 `base.css`
 *      （**页内内联**）里 ⇒ 看不见外链 CSS 也照样能判对；
 *      直到有一个容器的规则住进**外链** `_paper.css`，洞才露出来。
 *
 * 本自测要证明四件事：
 *   AL0 **基线是绿的**（这套夹具本身没有别的毛病 ⇒ 下面的红不是噪声）；
 *   AL1 **判据级负对照**：把门禁副本里的解析方式换回「按站点根解析」，
 *        同一份**原样**的夹具**转红** ⇒ 证明 AL0 那条绿**确实是「解析方式」
 *        挣来的**（换回旧写法就看不见嵌套页的外链 CSS ⇒ 那个容器就没有下划线了）。
 *        ⚠️ 方向与常见的负对照相反：这里被「卸掉」的是**修法**，
 *           所以基线由绿转红 —— 它的作用同样是**归属证明**
 *           （「那条绿来自解析方式」这件事，被反向钉住）。
 *   AL2 把**外链** CSS 里的下划线规则拿掉 ⇒ A2 判红
 *        （证明外链 CSS 真的被读到了 —— 不是「读了但没看」）；
 *   AL3 嵌套页的 href 写成**浏览器也解析不到**的形式 ⇒ A2 判红
 *        （证明解析方式与浏览器一致，而不是"凑巧能找到一份 CSS"）。
 *
 * 夹具是**真实产物 + 真实源码的副本**：门禁要判的是产物里的东西，
 * 凭空造一个最小页面反而会踩到别的判据（A4 / A7 / A8 都跟真实 CSS 有关），
 * 红因就不纯了 ⇒ 只保留真实站点的 HTML 与 CSS，再**定点**改一处。
 * ⚠️ 全程**不动仓库里的任何文件** —— 改的都是临时目录里的副本。
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(ROOT, "scripts", "check-a11y.cjs");
const REAL_SITE = path.join(ROOT, "_site");
const REAL_SRC = path.join(ROOT, "src");

/* 门禁 A2 的「正文容器」清单里，唯一一个**下划线规则住在外链 CSS** 的容器。
   选它是因为门禁修好之前，嵌套页**看不见**外链 CSS ⇒ 这一格正好能分辨。
   （其余 5 个容器的规则都住在 base.css —— 那是**页内内联**的，任何解析方式都看得见。） */
const OUTER_RULE_SEL = ".paper-related__list a";
/* 站点里那一篇声明了 relatedPaper 的笔记页 / 那一篇论文页 —— 嵌套两层深。 */
const NESTED_PAGE = path.join("papers", "trmm-thunderstorm-stages", "index.html");

/* 门禁里「解析外链 href」那几行的**现状**（修好之后的写法）。
   负对照要把它换回「按站点根解析」的旧写法。 */
const NEW_RESOLUTION = `      const p = raw.startsWith("/")
        ? path.resolve(SITE, raw.slice(1))
        : path.resolve(SITE, path.dirname(rel), raw);
      if (!p.startsWith(SITE + path.sep)) continue;`;
/* 旧写法：永远相对**站点根**解析 ⇒ 嵌套页的 `../../assets/...` 会解到 _site 之外。 */
const OLD_RESOLUTION = `      const p = path.join(SITE, raw.replace(/^\\.?\\//, ""));`;

if (!fs.existsSync(REAL_SITE)) {
  console.error(
    `a11y 外链样式表自测失败：找不到产物目录 ${REAL_SITE} —— 夹具站的基线要靠它，先跑一次 npm run build。`
  );
  process.exit(1);
}

/* 门禁原件的指纹（在跑任何档位**之前**取）——
   自测全程只在**临时目录的副本**上注入与改写 ⇒ 仓库里的门禁原件一个字节都不能变。 */
const gateHashBefore = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");

/* ---------------- 夹具 ---------------- */

function copyTree(srcDir, dstDir, keep) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const e of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, e.name);
    const d = path.join(dstDir, e.name);
    if (e.isDirectory()) {
      copyTree(s, d, keep);
      continue;
    }
    if (!e.isFile()) continue;
    if (keep && !keep(e.name)) continue;
    fs.copyFileSync(s, d);
  }
}

/**
 * 造一个夹具站：真实产物的 HTML/CSS + 真实源码。
 * mutate(fixture) 可以定点改副本里的东西（注入）。
 * gateMutate(src) 可以改门禁副本的源码（负对照用）。
 */
function buildFixture(mutate, gateMutate) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mh-a11y-links-"));
  // 产物：只要 HTML 与 CSS（门禁只读这两类）
  copyTree(REAL_SITE, path.join(root, "_site"), (n) => n.endsWith(".html") || n.endsWith(".css"));
  // 源码：A2 的源级兜底、A4 / A8 都要读 src
  copyTree(REAL_SRC, path.join(root, "src"));
  // 门禁副本
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  let gateSrc = fs.readFileSync(GATE, "utf8");
  if (gateMutate) gateSrc = gateMutate(gateSrc);
  fs.writeFileSync(path.join(root, "scripts", "check-a11y.cjs"), gateSrc);

  const fixture = {
    root,
    gatePath: path.join(root, "scripts", "check-a11y.cjs"),
    site: path.join(root, "_site"),
    src: path.join(root, "src"),
  };
  if (mutate) mutate(fixture);
  return fixture;
}

/* ---------------- 跑门禁副本 ---------------- */

/** 从门禁输出里解析红因判据号（门禁每条红因都以「门禁 A<n>：」开头）。 */
function causesOf(stderr) {
  const causes = new Set();
  const unknown = [];
  for (const line of stderr.split("\n")) {
    const m = /门禁\s+(A\d+)：/.exec(line);
    if (m) causes.add(m[1]);
    else if (/^\s{2}\S/.test(line) && line.trim()) unknown.push(line.trim());
  }
  return { causes: [...causes].sort(), unknown };
}

function runGate(fixture) {
  const r = spawnSync(process.execPath, [fixture.gatePath], {
    env: { ...process.env },
    encoding: "utf8",
  });
  const err = r.stderr || "";
  const { causes, unknown } = causesOf(err);
  const crashed =
    /SyntaxError|ReferenceError|TypeError|Node\.js v/.test(err) ||
    (r.status !== 0 && r.status !== 1);
  return { code: r.status, err, causes, unknown, crashed };
}

/* ---------------- 注入工具 ---------------- */

/** 在一份 CSS 里，把**某个选择器的那一条规则**里的 `text-decoration: underline` 拿掉。 */
function dropUnderline(css, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, "m");
  const m = re.exec(css);
  if (!m) throw new Error(`注入锚点不存在：CSS 里找不到规则「${selector}」`);
  if (!/text-decoration\s*:\s*underline/.test(m[2])) {
    throw new Error(`注入锚点不存在：规则「${selector}」里没有 text-decoration: underline`);
  }
  const body = m[2].replace(/text-decoration\s*:\s*underline/, "text-decoration: none");
  const rule = m[0].slice(m[1].length).replace(m[2], body);
  return css.slice(0, m.index) + m[1] + rule + css.slice(m.index + m[0].length);
}

/** 把一份 HTML 里某个精确字符串替换掉；找不到就抛（坏跑必须当场暴露）。 */
function replaceOnce(text, from, to, what) {
  if (text.indexOf(from) === -1) throw new Error(`注入锚点不存在：${what}`);
  return text.replace(from, to);
}

/* ---------------- 注入档 ---------------- */

const CASES = [
  {
    id: "AL0",
    label: "基线（真实产物原样）",
    expect: "green",
  },

  {
    id: "AL1",
    label: "判据级负对照：把 href 解析换回「按站点根解析」⇒ 原样夹具转红",
    expect: "red",
    causes: ["A2"],
    gateMutate: (src) => {
      if (src.split(NEW_RESOLUTION).length - 1 !== 1) {
        throw new Error("门禁里「解析外链 href」那几行的写法变了 —— AL1 这一档的负对照锚点对不上");
      }
      return src.split(NEW_RESOLUTION).join(OLD_RESOLUTION);
    },
  },

  {
    id: "AL2",
    label: "外链 CSS 里的下划线规则被拿掉（嵌套页）⇒ 必须判红",
    expect: "red",
    causes: ["A2"],
    apply: (f) => {
      // 产物里的外链 CSS（components.css 是 _paper.css 的产物）
      const p = path.join(f.site, "assets", "css", "components.css");
      fs.writeFileSync(p, dropUnderline(fs.readFileSync(p, "utf8"), OUTER_RULE_SEL));
      // 源码里那一份也拿掉（源级兜底不该替产物级判据把洞遮住）
      const s = path.join(f.src, "assets", "css", "components", "_paper.css");
      fs.writeFileSync(s, dropUnderline(fs.readFileSync(s, "utf8"), OUTER_RULE_SEL));
    },
  },

  {
    id: "AL3",
    label: "嵌套页的 href 写成浏览器也解析不到的形式 ⇒ 必须判红",
    expect: "red",
    causes: ["A2"],
    apply: (f) => {
      // 论文页在两层深；把它的 components.css href 写成 "./assets/css/…" ——
      // 浏览器从 /papers/x/ 出发也解析不到那个位置（它会去 /papers/x/assets/css/…）
      const p = path.join(f.site, NESTED_PAGE);
      const html = fs.readFileSync(p, "utf8");
      fs.writeFileSync(
        p,
        replaceOnce(
          html,
          'rel="stylesheet" href="../../assets/css/components.css"',
          'rel="stylesheet" href="./assets/css/components.css"',
          "论文页指向 components.css 的外链"
        )
      );
    },
  },
];

/* ---------------- 跑全部档位 ---------------- */

console.log("a11y 门禁 · 外链样式表解析 · 本地夹具自测：\n");

const failures = [];
let pass = 0;
let failCount = 0;

for (const c of CASES) {
  let fixture;
  try {
    fixture = buildFixture(c.apply || null, c.gateMutate || null);
  } catch (e) {
    failCount++;
    failures.push(`${c.id} ${c.label}：夹具搭不起来：${e.message}`);
    console.log(`  ✗ ${c.id} ${c.label} → 夹具搭不起来`);
    continue;
  }
  const r = runGate(fixture);
  fs.rmSync(fixture.root, { recursive: true, force: true });

  if (r.crashed) {
    failCount++;
    failures.push(`${c.id} ${c.label}：门禁崩了（不是判红，是脚本炸了）\n${r.err.trim()}`);
    console.log(`  ✗ ${c.id} ${c.label} → 门禁崩溃`);
    continue;
  }
  if (r.unknown.length) {
    failCount++;
    failures.push(
      `${c.id} ${c.label}：有一条红因落不进任何判据（没有「门禁 A<n>：」标记）\n${r.unknown.join("\n")}`
    );
    console.log(`  ✗ ${c.id} ${c.label} → 红因没有判据标记`);
    continue;
  }
  if (c.expect === "green") {
    if (r.code !== 0 || r.causes.length) {
      failCount++;
      failures.push(
        `${c.id} ${c.label}：期望判绿，实际 exit ${r.code}，红因 ${r.causes.join(" + ") || "（无）"}\n${r.err.trim()}`
      );
      console.log(`  ✗ ${c.id} ${c.label} → 实际判红（不符合预期）`);
      continue;
    }
  } else {
    const want = (c.causes || []).slice().sort();
    if (r.code !== 1) {
      failCount++;
      failures.push(
        `${c.id} ${c.label}：期望 exit 1，实际 exit ${r.code}（期望红因判据：${want.join(" + ")}）\n${r.err.trim()}`
      );
      console.log(`  ✗ ${c.id} ${c.label} → 未按预期判红（exit ${r.code}）`);
      continue;
    }
    if (want.join(",") !== r.causes.join(",")) {
      failCount++;
      failures.push(
        `${c.id} ${c.label}：红因判据集合应为 ${want.join(" + ")}，实际 ${r.causes.join(" + ")}\n${r.err.trim()}`
      );
      console.log(`  ✗ ${c.id} ${c.label} → 红因集合不符`);
      continue;
    }
  }
  pass++;
  const detail = c.expect === "green" ? "判绿" : `判红且红因集合恰为 ${r.causes.join(" + ")}`;
  console.log(`  ✓ ${c.id} ${c.label} → ${detail}（符合预期）`);
}

/* ---------------- 覆盖度自证 ----------------
   AL1 与 AL3 必须都在（少一档 ⇒ 「外链 CSS 真的被读到了」这件事就没人证明）。 */
const REQUIRED = ["AL0", "AL1", "AL2", "AL3"];
const covered = new Set(CASES.map((c) => c.id));
const missing = REQUIRED.filter((id) => !covered.has(id));
if (missing.length) {
  failCount++;
  failures.push(
    `覆盖度自证：档位 ${missing.join("、")} 不在矩阵里 —— ` +
      `「外链样式表解析」这一格的自证缺档就等于没自证。`
  );
  console.log(`  ✗ 覆盖度自证：档位 ${missing.join("、")} 缺失`);
}

/* ---------------- 门禁原件必须逐字节未变 ---------------- */
const gateHashAfter = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");
if (gateHashAfter !== gateHashBefore) {
  failCount++;
  failures.push("门禁原件被改了 —— 自测只许改副本，原件必须逐字节未变。");
  console.log("  ✗ 门禁原件被改了");
}

/* ---------------- 汇总 ---------------- */

if (failCount) {
  console.error(`\na11y 外链样式表自测：${failCount} 档未通过。`);
  failures.forEach((f) => console.error(`  ✗ ${f}\n`));
  process.exit(1);
}
console.log(
  `\na11y 外链样式表自测：${pass} 档全部符合预期` +
    `（基线判绿 · 换回旧解析方式转红（归属证明）· 外链 CSS 缺下划线判红 · ` +
    `浏览器也解析不到的 href 判红），` +
    `覆盖 AL0–AL3。`
);
