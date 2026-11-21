#!/usr/bin/env node
/**
 * 站内安全响应头门禁（scripts/check-security-headers.cjs）的本地夹具自测。
 *
 * 这个自测要证明三件事，缺一不可：
 *   ① 门禁**能变红** —— 每条判据各有一档注入，让它真的报出来。
 *   ② 门禁**红得准** —— 只断言「注入能变红」不够，那只说明门禁**有反应**，
 *      不说明红因来自**那一条判据**。所以每档红都同时断言两件事：
 *      · 该条判据的编号**必须出现在失败条目里**；
 *      · **其它**判据的编号**必须不出现**（否则就是同源缺陷，红因不纯）。
 *      再给每条判据补一档**负对照**：把门禁副本里的 `const SECn_ON = …`
 *      改成 false 之后，对应的注入必须**转绿** —— 才能证明红因确实是这一条
 *      判据判出来的。
 *   ③ 门禁**不假红** —— 基线档必须绿，且「声明在 head 之外」这一形态
 *      只由 SEC5 报（不与 SEC1/SEC2 重复报同一件事）。
 *
 * 夹具站是**临时目录里的假产物**（不是真的 _site）；注入全部打在副本上；
 * 跑完断言仓库里真的那份门禁原件**一个字节都没变**。
 *
 * 用法：node scripts/test-security-headers.cjs
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(ROOT, "scripts", "check-security-headers.cjs");

if (!fs.existsSync(GATE)) {
  console.error("站内安全响应头门禁自测失败：找不到门禁原件 —— 坏跑。");
  process.exit(1);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-sec-selftest-"));
const gateCopy = path.join(tmp, "check-security-headers.cjs");
const beforeGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");

/* ---------- 夹具页面 ---------- */

/** 合规页：两条头都在 <head> 里。 */
const PAGE_OK = `<!doctype html>
<html><head><meta charset="UTF-8" />
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
<title>ok</title></head>
<body><p>ok</p></body></html>`;

/** 缺 X-Content-Type-Options。 */
const PAGE_NO_NOSNIFF = `<!doctype html>
<html><head><meta charset="UTF-8" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
</head><body><p>ok</p></body></html>`;

/** X-Content-Type-Options 的值被改弱。 */
const PAGE_WEAK_NOSNIFF = `<!doctype html>
<html><head>
<meta http-equiv="X-Content-Type-Options" content="none" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
</head><body><p>ok</p></body></html>`;

/** 同一头重复声明两次。 */
const PAGE_DUP_NOSNIFF = `<!doctype html>
<html><head>
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
</head><body><p>ok</p></body></html>`;

/** 缺 Referrer-Policy。 */
const PAGE_NO_REFERRER = `<!doctype html>
<html><head>
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
</head><body><p>ok</p></body></html>`;

/** Referrer-Policy 的值被改成宽松档。 */
const PAGE_LOOSE_REFERRER = `<!doctype html>
<html><head>
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="unsafe-url" />
</head><body><p>ok</p></body></html>`;

/** 白名单外的 http-equiv（跳转面）。 */
const PAGE_REFRESH = `<!doctype html>
<html><head>
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
<meta http-equiv="refresh" content="0; url=https://example.invalid/" />
</head><body><p>ok</p></body></html>`;

/** 两条头都落在 body 里（浏览器会静默忽略）。 */
const PAGE_META_IN_BODY = `<!doctype html>
<html><head><meta charset="UTF-8" /></head>
<body><meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
<p>ok</p></body></html>`;

/** 页面压根没有 <head>。 */
const PAGE_NO_HEAD = `<!doctype html>
<html><body><meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
<p>ok</p></body></html>`;

/** 头名大小写不同 —— 头名大小写不敏感 ⇒ 不得判红。 */
const PAGE_LOWERCASE_NAMES = `<!doctype html>
<html><head>
<meta http-equiv="x-content-type-options" content="nosniff" />
<meta http-equiv="referrer-policy" content="strict-origin-when-cross-origin" />
</head><body><p>ok</p></body></html>`;

/** `<script>` / `<style>` / 注释里出现的 "<meta http-equiv" 字样 —— 不是标签，不算。 */
const PAGE_TEXTUAL = `<!doctype html>
<html><head>
<meta http-equiv="X-Content-Type-Options" content="nosniff" />
<meta http-equiv="Referrer-Policy" content="strict-origin-when-cross-origin" />
<style>/* <meta http-equiv="refresh"> 出现在注释里 */</style>
</head><body><script>var s = '<meta http-equiv="refresh" content="0">';</script>
<p>ok</p></body></html>`;

const PKG_OK = {
  name: "mh-sec-fixture",
  private: true,
  scripts: {
    build: "npm run check:security-headers && npm run build-site",
    "check:security-headers": "node scripts/check-security-headers.cjs",
  },
};

const PKG_UNWIRED = {
  name: "mh-sec-fixture",
  private: true,
  scripts: {
    build: "node scripts/build-site.cjs",
    "check:security-headers": "node scripts/check-security-headers.cjs",
  },
};

/* ---------- 造夹具 ---------- */

let fixtureSeq = 0;
function makeFixture(pages, pkg) {
  const dir = path.join(tmp, `fixture-${++fixtureSeq}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, html] of Object.entries(pages)) {
    fs.writeFileSync(path.join(dir, name), html, "utf8");
  }
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg || PKG_OK, null, 2), "utf8");
  return dir;
}

/* ---------- 跑门禁副本 ---------- */

function runGate(siteDir, pkgPath, env) {
  const res = spawnSync(process.execPath, [gateCopy], {
    env: { ...process.env, SITE_DIR: siteDir, PKG_PATH: pkgPath, ...(env || {}) },
    encoding: "utf8",
  });
  const out = `${res.stdout || ""}${res.stderr || ""}`;
  const seen = new Set();
  for (const code of ["SEC1", "SEC2", "SEC3", "SEC4", "SEC5", "SEC6"]) {
    if (out.includes(`✗ ${code} `)) seen.add(code);
  }
  return { code: res.status, out, seen };
}

/** 负对照用：把门禁副本里的判据开关改成 false。 */
function makeGateCopy(disable) {
  let src = fs.readFileSync(GATE, "utf8");
  for (const c of disable) {
    const re = new RegExp(`const ${c}_ON = process\\.env\\.${c}_ON !== "0";`);
    if (!re.test(src)) {
      console.error(`站内安全响应头门禁自测失败：门禁里找不到判据开关 ${c}_ON —— 负对照无法进行。`);
      process.exit(1);
    }
    src = src.replace(re, `const ${c}_ON = false;`);
  }
  fs.writeFileSync(gateCopy, src, "utf8");
}

/* ---------- 档位 ---------- */

const BASE_PAGES = {
  "index.html": PAGE_OK,
  "lower.html": PAGE_LOWERCASE_NAMES,
  "textual.html": PAGE_TEXTUAL,
};

const CASES = [
  {
    id: "SH0",
    name: "基线：两条头都在 <head> 里（头名大小写、script/style/注释里的字样都不得判红）",
    expect: "green",
    seen: [],
    run: () => {
      const dir = makeFixture(BASE_PAGES);
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH1",
    name: "缺 X-Content-Type-Options 这条 meta",
    expect: "red",
    seen: ["SEC1"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_NO_NOSNIFF });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH2",
    name: "X-Content-Type-Options 的值被改弱（none 而不是 nosniff）",
    expect: "red",
    seen: ["SEC1"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_WEAK_NOSNIFF });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH3",
    name: "同一条头在 <head> 里声明了两次",
    expect: "red",
    seen: ["SEC1"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_DUP_NOSNIFF });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH4",
    name: "缺 Referrer-Policy 这条 meta",
    expect: "red",
    seen: ["SEC2"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_NO_REFERRER });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH5",
    name: "Referrer-Policy 的值被改成宽松档（unsafe-url）",
    expect: "red",
    seen: ["SEC2"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_LOOSE_REFERRER });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH6",
    name: "白名单外的 http-equiv（refresh 跳转面）",
    expect: "red",
    seen: ["SEC3"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_REFRESH });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH7",
    name: "两条头都落在 body 里（浏览器会静默忽略 ⇒ 只有 SEC5 报，不与 SEC1/SEC2 重复报）",
    expect: "red",
    seen: ["SEC5"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_META_IN_BODY });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH8",
    name: "页面没有 <head>",
    expect: "red",
    seen: ["SEC5"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_NO_HEAD });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH9",
    name: "产物里一个 HTML 页面都没有（空跑防护）",
    expect: "red",
    seen: ["SEC4"],
    run: () => {
      const dir = makeFixture({}, PKG_OK);
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH10",
    name: "门禁自己被从 build 链里摘掉",
    expect: "red",
    seen: ["SEC4"],
    run: () => {
      const dir = makeFixture(BASE_PAGES, PKG_UNWIRED);
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "SH11",
    name: "「meta 设不了的那几条」清单被清空",
    expect: "red",
    seen: ["SEC6"],
    run: () => {
      const dir = makeFixture(BASE_PAGES);
      return runGate(dir, path.join(dir, "package.json"), { SEC_REMINDER_OVERRIDE: "[]" });
    },
  },
  {
    id: "NSH1",
    name: "负对照：卸掉 SEC1 判据 ⇒ SH1 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["SEC1"]);
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_NO_NOSNIFF });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "NSH2",
    name: "负对照：卸掉 SEC2 判据 ⇒ SH4 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["SEC2"]);
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_NO_REFERRER });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "NSH3",
    name: "负对照：卸掉 SEC3 判据 ⇒ SH6 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["SEC3"]);
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_REFRESH });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "NSH4",
    name: "负对照：卸掉 SEC4 判据 ⇒ SH10 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["SEC4"]);
      const dir = makeFixture(BASE_PAGES, PKG_UNWIRED);
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "NSH5",
    name: "负对照：卸掉 SEC5 判据 ⇒ SH7 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["SEC5"]);
      const dir = makeFixture({ ...BASE_PAGES, "bad.html": PAGE_META_IN_BODY });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "NSH6",
    name: "负对照：卸掉 SEC6 判据 ⇒ SH11 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["SEC6"]);
      const dir = makeFixture(BASE_PAGES);
      return runGate(dir, path.join(dir, "package.json"), { SEC_REMINDER_OVERRIDE: "[]" });
    },
  },
];

/* ---------- 跑档 ---------- */

let failed = 0;
const lines = [];

for (const c of CASES) {
  // 每档都从**门禁原件**重新复制一份，避免上一档的副本改动串味
  fs.copyFileSync(GATE, gateCopy);
  const r = c.run();
  const wantRed = c.expect === "red";
  const okCode = wantRed ? r.code === 1 : r.code === 0;
  const okSeen = c.seen.every((s) => r.seen.has(s)) && [...r.seen].every((s) => c.seen.includes(s));

  if (!okCode) {
    failed++;
    lines.push(`✗ ${c.id} ${c.name}：期望 exit ${wantRed ? 1 : 0}，实得 ${r.code}`);
  }
  if (!okSeen) {
    failed++;
    lines.push(
      `✗ ${c.id} ${c.name}：红因归属不纯 —— 期望只出现 [${c.seen.join(",")}]，实得 [${[...r.seen].join(",")}]`
    );
  }
  if (okCode && okSeen) {
    lines.push(`✓ ${c.id} ${c.name} → ${c.expect}`);
  }
  if (wantRed && !r.out.includes(`✗ ${c.seen[0]} `)) {
    failed++;
    lines.push(`✗ ${c.id} ${c.name}：失败条目里没有点名 ${c.seen[0]}`);
  }
}

/* ---------- 覆盖度自证：SEC1–SEC6 每条都至少有一档能证明它会变红 ---------- */
const covered = new Set();
for (const c of CASES) {
  if (c.expect === "red") for (const s of c.seen) covered.add(s);
}
for (const code of ["SEC1", "SEC2", "SEC3", "SEC4", "SEC5", "SEC6"]) {
  if (!covered.has(code)) {
    failed++;
    lines.push(`✗ 覆盖度自证失败：${code} 没有任何一档能证明它会变红`);
  }
}

/* ---------- 收尾自证：仓库里的门禁原件一个字节都没变 ---------- */
const afterGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");
if (beforeGate !== afterGate) {
  failed++;
  lines.push("✗ 自证失败：门禁原件被自测改动了 —— 注入必须只打在副本上。");
}

fs.rmSync(tmp, { recursive: true, force: true });

console.log(lines.join("\n"));
console.log("");

if (failed) {
  console.error(`站内安全响应头门禁自测未通过：${failed} 项失败（${CASES.length} 档 + 覆盖度自证）。`);
  process.exit(1);
}

console.log(
  `✓ 站内安全响应头门禁自测全部通过：${CASES.length} 档（` +
    `${CASES.filter((c) => c.expect === "red").length} 档判红 + ` +
    `${CASES.filter((c) => c.expect === "green").length} 档判绿，含 6 档判据级负对照）` +
    `；SEC1–SEC6 每条都有覆盖；仓库里的门禁原件一个字节都没变。`
);
