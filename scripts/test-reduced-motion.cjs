#!/usr/bin/env node
/**
 * 减少动效门禁（scripts/check-reduced-motion.cjs）的本地夹具自测。
 *
 * 这个自测要证明两件事，缺一不可：
 *   ① 门禁**能变红** —— 每条判据各有一档注入，让它真的报出来。
 *   ② 门禁**红得准** —— 只断言「注入能变红」不够，那只说明门禁**有反应**，
 *      不说明红因来自**那一条判据**。所以每档红都同时断言两件事：
 *      · 该条判据的编号**必须出现在失败条目里**（「· RMn：」）；
 *      · **其它**判据的编号**必须不出现**（否则就是同源缺陷，红因不纯）。
 *      再给每条判据补一档**负对照**：把门禁副本里的 `const RMn_ON = true;`
 *      改成 false 之后，对应的注入必须**转绿** —— 才能证明红因确实是这一条
 *      判据判出来的。
 *
 * 另有多档是「必须判绿」的边界负对照 —— 它们对应门禁头里写下的**假红清单**：
 *   · `print.css` 有动效却没有自己的 reduce 块（整站级判定，不是按文件判）；
 *   · `@supports (animation-timeline: scroll())` 里的特性查询不是声明；
 *   · `animation-timeline: none` 是显式关闭；
 *   · JS 注释里写的 requestAnimationFrame 不算真在用；
 *   · JS 注释里写「读过 prefers-reduced-motion」不算读过。
 *
 * 夹具站用**源码目录的副本**（门禁扫的是 src/assets/css 与 src/assets/js），
 * 注入全部打在副本上；跑完断言仓库里真的那份源码与门禁原件**一个字节都没变**。
 *
 * 用法：node scripts/test-reduced-motion.cjs
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(ROOT, "scripts", "check-reduced-motion.cjs");
const CSS_SRC = path.join(ROOT, "src", "assets", "css");
const JS_SRC = path.join(ROOT, "src", "assets", "js");

/* 注入锚点（相对源码目录；必须真实存在 —— 锚点不存在就是坏跑，当场暴露）。 */
const A11Y_CSS = path.join("a11y.css");
const BASE_CSS = path.join("base.css");
const NAV_CSS = path.join("components", "_nav.css");
const MAIN_JS = path.join("main.js");

for (const anchor of [
  path.join(CSS_SRC, A11Y_CSS),
  path.join(CSS_SRC, BASE_CSS),
  path.join(CSS_SRC, NAV_CSS),
  path.join(JS_SRC, MAIN_JS),
]) {
  if (!fs.existsSync(anchor)) {
    console.error(`减少动效门禁自测失败：找不到注入锚点 ${anchor} —— 坏跑。`);
    process.exit(1);
  }
}

/* ---------- 夹具站 ---------- */

function copyTree(fromDir, toDir) {
  fs.mkdirSync(toDir, { recursive: true });
  for (const e of fs.readdirSync(fromDir, { withFileTypes: true })) {
    if (e.name.startsWith("._")) continue; // exFAT 上的 AppleDouble 侧车
    if (e.name === ".DS_Store") continue;
    const p = path.join(fromDir, e.name);
    const dst = path.join(toDir, e.name);
    if (e.isDirectory()) copyTree(p, dst);
    else if (e.isFile()) fs.copyFileSync(p, dst);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-reduced-motion-selftest-"));

function buildFixture() {
  const root = fs.mkdtempSync(path.join(tmp, "case-"));
  copyTree(CSS_SRC, path.join(root, "css"));
  copyTree(JS_SRC, path.join(root, "js"));
  const gate = path.join(root, "check-reduced-motion.cjs");
  fs.copyFileSync(GATE, gate);
  return { root, gate, css: path.join(root, "css"), js: path.join(root, "js") };
}

/* ---------- 注入动作 ---------- */

/** 改一个文件：fn 收到原文，返回新原文；返回是否真的改动了。 */
function mutate(file, fn) {
  const before = fs.readFileSync(file, "utf8");
  const after = fn(before);
  if (after === before) return false;
  fs.writeFileSync(file, after);
  return true;
}

/**
 * 删掉一份「通配 reduce 兜底块」。
 * 兜底块在两份文件里长得一模一样（a11y.css 与 base.css 各一份），
 * 所以删的时候按**块的内容**定位，而不是按行号。
 */
function removeWildcardFallback(file) {
  const ok = mutate(file, (t) => {
    const start = t.indexOf("@media (prefers-reduced-motion: reduce)");
    if (start < 0) return t;
    const marker = "scroll-behavior: auto !important;";
    const mi = t.indexOf(marker, start);
    if (mi < 0) return t;
    const end = t.indexOf("}", mi);
    if (end < 0) return t;
    return t.slice(0, start) + t.slice(end + 1);
  });
  if (!ok) throw new Error(`没能从 ${file} 删掉通配 reduce 兜底块`);
}

/** 在门禁副本里把某条判据卸掉（`const RMn_ON = true;` → false）。 */
function patchGate(fx, name) {
  const needle = `const ${name}_ON = true;`;
  const before = fs.readFileSync(fx.gate, "utf8");
  if (!before.includes(needle)) throw new Error(`门禁副本里找不到 ${needle}`);
  fs.writeFileSync(fx.gate, before.replace(needle, `const ${name}_ON = false;`));
}

const INJECT = {
  /* RM1：两份通配兜底都删掉 ⇒ 整站再没有兜底 */
  noFallback: (fx) => {
    removeWildcardFallback(path.join(fx.css, A11Y_CSS));
    removeWildcardFallback(path.join(fx.css, BASE_CSS));
  },
  /* RM1：兜底还在，但两侧的压制声明都被删了（只剩 scroll-behavior） */
  fallbackWithoutSuppress: (fx) => {
    const ok = mutate(path.join(fx.css, A11Y_CSS), (t) =>
      t
        .replace("    animation-duration: 0.01ms !important;\n", "")
        .replace("    animation-iteration-count: 1 !important;\n", "")
        .replace("    transition-duration: 0.01ms !important;\n", "")
    );
    if (!ok) throw new Error("没能删掉 a11y.css 的压制声明");
    removeWildcardFallback(path.join(fx.css, BASE_CSS));
  },
  /* RM2：滚动驱动动画失去 no-preference 门控 */
  timelineUngated: (fx) => {
    const ok = mutate(path.join(fx.css, NAV_CSS), (t) =>
      t.replace(
        "  @media (prefers-reduced-motion: no-preference) {\n    html body .topbar {",
        "  {\n    html body .topbar {"
      )
    );
    if (!ok) throw new Error("没能把 _nav.css 的 no-preference 包裹摘掉");
  },
  /* RM3：JS 不读 prefers-reduced-motion */
  jsIgnoresPreference: (fx) => {
    const ok = mutate(path.join(fx.js, MAIN_JS), (t) =>
      t.replace(
        'window.matchMedia("(prefers-reduced-motion: reduce)")',
        'window.matchMedia("(min-width: 1px)")'
      )
    );
    if (!ok) throw new Error("没能把 main.js 的 prefers-reduced-motion 读取换掉");
  },
  /* RM4：把样式表扫到只剩一张 ⇒ 覆盖度自证必须判红 */
  onlyOneCss: (fx) => {
    for (const e of fs.readdirSync(fx.css)) {
      if (e === A11Y_CSS) continue;
      const p = path.join(fx.css, e);
      if (fs.statSync(p).isDirectory()) fs.rmSync(p, { recursive: true, force: true });
      else fs.rmSync(p, { force: true });
    }
  },
  /* RM5：两份兜底内容分叉 */
  fallbackForked: (fx) => {
    const ok = mutate(path.join(fx.css, BASE_CSS), (t) =>
      t.replace("    animation-iteration-count: 1 !important;\n", "")
    );
    if (!ok) throw new Error("没能让 base.css 的兜底与 a11y.css 分叉");
  },
  /* 假红①：print.css 有动效却没有自己的 reduce 块 —— 整站级判定，不该红 */
  printCssHasNoOwnBlock: (fx) => {
    const p = path.join(fx.css, "print.css");
    if (!fs.existsSync(p)) throw new Error("找不到 print.css");
    const ok = mutate(p, (t) => t + "\n.probe-print { transition: opacity .2s; }\n");
    if (!ok) throw new Error("没能往 print.css 追加一条动效");
  },
  /* 假红②：@supports 里的 animation-timeline 是特性查询，不是声明 */
  supportsFeatureQuery: (fx) => {
    const ok = mutate(path.join(fx.css, NAV_CSS), (t) =>
      t + "\n@supports (animation-timeline: view()) { .probe { color: red; } }\n"
    );
    if (!ok) throw new Error("没能往 _nav.css 追加一条 @supports 特性查询");
  },
  /* 假红③：animation-timeline: none 是显式关闭 */
  timelineNone: (fx) => {
    const ok = mutate(path.join(fx.css, "pages.css"), (t) =>
      t + "\n.probe-none { animation-timeline: none; }\n"
    );
    if (!ok) throw new Error("没能往 pages.css 追加 animation-timeline: none");
  },
  /* 假红④：JS 注释里写的 requestAnimationFrame 不算真在用 */
  rafInComment: (fx) => {
    const ok = mutate(path.join(fx.js, MAIN_JS), (t) => t + "\n// legacy: requestAnimationFrame(loop)\n");
    if (!ok) throw new Error("没能往 main.js 追加一行注释");
  },
  /* 假红⑤：偏好只写在注释里不算读过 ⇒ 这一档**应该红**（RM3） */
  preferenceOnlyInComment: (fx) => {
    const p = path.join(fx.js, MAIN_JS);
    const ok = mutate(p, (t) =>
      "// 这里读过 prefers-reduced-motion\n" +
        t.replace(
          'window.matchMedia("(prefers-reduced-motion: reduce)")',
          'window.matchMedia("(min-width: 1px)")'
        )
    );
    if (!ok) throw new Error("没能把 main.js 的偏好读取挪进注释");
  },
};

/* ---------- 跑门禁 ---------- */

function runGate(fx) {
  const env = Object.assign({}, process.env, {
    RM_CSS_DIR: fx.css,
    RM_JS_DIR: fx.js,
  });
  const r = spawnSync(process.execPath, [fx.gate], { env, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}` };
}

/** 失败条目在门禁输出里长这样：「  · RM1：……」 —— 只认这一种，不认通过行。 */
function failBullet(out, id) {
  return out.includes("· " + id + "：");
}

/** 输出里出现了哪些判据编号的失败条目。 */
function bulletsFound(out) {
  const ids = new Set();
  const re = /· (RM\d)：/g;
  let m;
  while ((m = re.exec(out)) !== null) ids.add(m[1]);
  return ids;
}

/* ---------- 注入矩阵 ---------- */

const CASES = [
  {
    id: "RS0",
    expect: "green",
    desc: "基线：真实源码（兜底在、滚动动画已门控、JS 读了偏好）",
    apply: () => {},
  },
  {
    id: "RS1",
    expect: "red",
    must: ["RM1"],
    forbid: ["RM2", "RM3", "RM4", "RM5"],
    desc: "两份通配兜底都删掉 ⇒ 全站再没有兜底（RM1）",
    apply: (fx) => INJECT.noFallback(fx),
  },
  {
    id: "RS2",
    expect: "red",
    must: ["RM1"],
    forbid: ["RM2", "RM3", "RM4", "RM5"],
    desc: "兜底还在但压制声明被删 ⇒ 兜底压不住动效（RM1）",
    apply: (fx) => INJECT.fallbackWithoutSuppress(fx),
  },
  {
    id: "RS3",
    expect: "red",
    must: ["RM2"],
    forbid: ["RM1", "RM3", "RM4", "RM5"],
    desc: "滚动驱动动画失去 no-preference 门控（RM2）",
    apply: (fx) => INJECT.timelineUngated(fx),
  },
  {
    id: "RS4",
    expect: "red",
    must: ["RM3"],
    forbid: ["RM1", "RM2", "RM4", "RM5"],
    desc: "JS 不读 prefers-reduced-motion（RM3）",
    apply: (fx) => INJECT.jsIgnoresPreference(fx),
  },
  {
    id: "RS5",
    expect: "red",
    must: ["RM4"],
    forbid: ["RM1", "RM2", "RM3", "RM5"],
    desc: "样式表只剩一张 ⇒ 覆盖度自证必须判红（RM4）",
    apply: (fx) => INJECT.onlyOneCss(fx),
  },
  {
    id: "RS6",
    expect: "red",
    must: ["RM5"],
    forbid: ["RM1", "RM2", "RM3", "RM4"],
    desc: "两份兜底内容分叉（RM5）",
    apply: (fx) => INJECT.fallbackForked(fx),
  },
  {
    id: "RS7",
    expect: "green",
    desc: "假红清单第 ① 条：print.css 有动效却没有自己的 reduce 块 ⇒ 整站级判定，不判红",
    apply: (fx) => INJECT.printCssHasNoOwnBlock(fx),
  },
  {
    id: "RS8",
    expect: "green",
    desc: "假红清单第 ② 条：@supports 里的 animation-timeline 是特性查询，不是声明",
    apply: (fx) => INJECT.supportsFeatureQuery(fx),
  },
  {
    id: "RS9",
    expect: "green",
    desc: "假红清单第 ③ 条：animation-timeline: none 是显式关闭，不判红",
    apply: (fx) => INJECT.timelineNone(fx),
  },
  {
    id: "RS10",
    expect: "green",
    desc: "假红清单第 ④ 条：JS 注释里写的 requestAnimationFrame 不算真在用",
    apply: (fx) => INJECT.rafInComment(fx),
  },
  {
    id: "RS11",
    expect: "red",
    must: ["RM3"],
    forbid: ["RM1", "RM2", "RM4", "RM5"],
    desc: "假红清单第 ⑤ 条：偏好只写在注释里不算读过 ⇒ RM3 照样判红",
    apply: (fx) => INJECT.preferenceOnlyInComment(fx),
  },
  {
    id: "RS12",
    expect: "green",
    desc: "负对照：卸掉 RM1 判定 ⇒ RS1 的注入转绿",
    apply: (fx) => {
      patchGate(fx, "RM1");
      INJECT.noFallback(fx);
    },
  },
  {
    id: "RS13",
    expect: "green",
    desc: "负对照：卸掉 RM2 判定 ⇒ RS3 的注入转绿",
    apply: (fx) => {
      patchGate(fx, "RM2");
      INJECT.timelineUngated(fx);
    },
  },
  {
    id: "RS14",
    expect: "green",
    desc: "负对照：卸掉 RM3 判定 ⇒ RS4 的注入转绿",
    apply: (fx) => {
      patchGate(fx, "RM3");
      INJECT.jsIgnoresPreference(fx);
    },
  },
  {
    id: "RS15",
    expect: "green",
    desc: "负对照：卸掉 RM4 判定 ⇒ RS5 的注入转绿",
    apply: (fx) => {
      patchGate(fx, "RM4");
      INJECT.onlyOneCss(fx);
    },
  },
  {
    id: "RS16",
    expect: "green",
    desc: "负对照：卸掉 RM5 判定 ⇒ RS6 的注入转绿",
    apply: (fx) => {
      patchGate(fx, "RM5");
      INJECT.fallbackForked(fx);
    },
  },
];

/* ---------- 真目录与门禁原件的指纹（跑完自证没被动过） ---------- */

function fingerprint(dir) {
  const hash = crypto.createHash("sha256");
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1
    )) {
      if (e.name.startsWith("._")) continue;
      const p = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) hash.update(r).update(fs.readFileSync(p));
    }
  };
  walk(dir, "");
  return hash.digest("hex");
}

const beforeCss = fingerprint(CSS_SRC);
const beforeJs = fingerprint(JS_SRC);
const beforeGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");

/* ---------- 跑 ---------- */

let failed = 0;
const lines = [];
for (const c of CASES) {
  const fx = buildFixture();
  try {
    c.apply(fx);
  } catch (e) {
    failed++;
    lines.push(`✗ ${c.id} 注入失败：${e.message}`);
    fs.rmSync(fx.root, { recursive: true, force: true });
    continue;
  }
  const { code, out } = runGate(fx);
  fs.rmSync(fx.root, { recursive: true, force: true });

  const problems = [];
  if (c.expect === "green") {
    if (code !== 0) {
      const found = [...bulletsFound(out)].join(",") || "（无判据编号）";
      problems.push(`应该判绿却 exit ${code}，失败条目：${found}`);
    }
  } else {
    if (code === 0) problems.push("应该判红却 exit 0");
    for (const id of c.must || []) {
      if (!failBullet(out, id)) problems.push(`失败条目里没有点名 ${id}`);
    }
    for (const id of c.forbid || []) {
      if (failBullet(out, id)) problems.push(`失败条目里出现了不该有的 ${id}（红因不纯）`);
    }
  }

  if (problems.length) {
    failed++;
    lines.push(`✗ ${c.id} ${c.desc}`);
    for (const p of problems) lines.push(`    · ${p}`);
    if (code !== 0) {
      for (const line of out.split("\n")) {
        if (line.trim()) lines.push(`    | ${line}`);
      }
    }
  } else {
    lines.push(`✓ ${c.id} ${c.desc}`);
  }
}

/* ---------- 覆盖度自证：每条判据都至少有一档能证明它会变红 ---------- */

const CRITERIA = ["RM1", "RM2", "RM3", "RM4", "RM5"];
for (const crit of CRITERIA) {
  const covered = CASES.some((c) => c.expect === "red" && (c.must || []).includes(crit));
  if (!covered) {
    failed++;
    lines.push(`✗ COV 判据 ${crit} 没有任何一档能证明它会变红 —— 覆盖度缺口。`);
  }
}

/* ---------- 收尾自证：仓库里的原件一个字节都没变 ---------- */

const afterCss = fingerprint(CSS_SRC);
const afterJs = fingerprint(JS_SRC);
const afterGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");
if (beforeCss !== afterCss) {
  failed++;
  lines.push("✗ 自证失败：src/assets/css 被自测改动了 —— 注入必须只打在副本上。");
}
if (beforeJs !== afterJs) {
  failed++;
  lines.push("✗ 自证失败：src/assets/js 被自测改动了 —— 注入必须只打在副本上。");
}
if (beforeGate !== afterGate) {
  failed++;
  lines.push("✗ 自证失败：门禁原件被自测改动了 —— 负对照必须在副本上卸判据。");
}

fs.rmSync(tmp, { recursive: true, force: true });

console.log(lines.join("\n"));
console.log("");

if (failed) {
  console.error(`减少动效门禁自测未通过：${failed} 项失败（${CASES.length} 档 + 覆盖度自证）。`);
  process.exit(1);
}

console.log(
  `✓ 减少动效门禁自测全部通过：${CASES.length} 档（` +
    `${CASES.filter((c) => c.expect === "red").length} 档判红 + ` +
    `${CASES.filter((c) => c.expect === "green").length} 档判绿，含 5 档判据级负对照）` +
    `；RM1–RM5 每条都至少有一档能证明它会变红；仓库里的源码与门禁原件一个字节都没变。`
);
