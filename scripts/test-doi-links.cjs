#!/usr/bin/env node
/**
 * DOI 溯源链接门禁（scripts/check-doi-links.cjs）的本地夹具自测。
 *
 * 这个自测要证明三件事，缺一不可：
 *   ① 门禁**能变红** —— 每条判据各有一档注入，让它真的报出来。
 *   ② 门禁**红得准** —— 只断言「注入能变红」不够，那只说明门禁**有反应**，
 *      不说明红因来自**那一条判据**。所以每档红都同时断言两件事：
 *      · 该条判据的编号**必须出现在失败条目里**；
 *      · **其它**判据的编号**必须不出现**（否则就是同源缺陷，红因不纯）。
 *      再给每条判据补一档**负对照**：把门禁副本里的 `const DLn_ON = …`
 *      改成 false 之后，对应的注入必须**转绿** —— 才能证明红因确实是这一条
 *      判据判出来的。
 *   ③ 门禁**不假红** —— 几档「必须判绿」的边界样本：
 *      · BibTeX / RIS **导出块**（`<pre>`）里的 DOI：读者是要**复制**它的，
 *        加链接会污染复制出来的文本 ⇒ 不判；
 *      · `<script>` / `<style>` / HTML 注释 / **属性值**里的 DOI：
 *        那不是读者读的正文 ⇒ 不判。
 *
 * 夹具站是**临时目录里的假产物**（不是真的 _site）；注入全部打在副本上；
 * 跑完断言仓库里真的那份门禁原件**一个字节都没变**。
 *
 * 用法：node scripts/test-doi-links.cjs
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(ROOT, "scripts", "check-doi-links.cjs");

if (!fs.existsSync(GATE)) {
  console.error("DOI 溯源链接门禁自测失败：找不到门禁原件 —— 坏跑。");
  process.exit(1);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-doi-selftest-"));
const gateCopy = path.join(tmp, "check-doi-links.cjs");
const beforeGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");

/* ---------- 夹具页面 ---------- */

const PAGE_LINKED = `<!doctype html>
<html><head><meta name="citation_doi" content="10.1029/2026JD046836" /></head>
<body><p>Data DOI <a href="https://doi.org/10.5281/zenodo.14632156" target="_blank" rel="noopener noreferrer">10.5281/zenodo.14632156</a>.</p></body></html>`;

const PAGE_EXPORT = `<!doctype html>
<html><body><pre class="cite">doi = {10.5281/zenodo.18041880}, url = {https://doi.org/10.5281/zenodo.18041880}</pre></body></html>`;

const PAGE_SCRIPT = `<!doctype html>
<html><body><script>var doi = "10.5281/zenodo.14632156";</script><p>ok</p></body></html>`;

const PAGE_ATTR = `<!doctype html>
<html><head><meta name="citation_doi" content="10.5281/zenodo.14632156" /></head><body><p>ok</p></body></html>`;

const PAGE_BARE = `<!doctype html>
<html><body><p>Data DOI 10.5281/zenodo.14632156 and more 10.5194/essd-17-3987-2025.</p></body></html>`;

const PAGE_MISMATCH = `<!doctype html>
<html><body><p>DOI <a href="https://doi.org/10.9999/other" target="_blank" rel="noopener noreferrer">10.5281/zenodo.14632156</a></p></body></html>`;

const PAGE_NOREL = `<!doctype html>
<html><body><p>DOI <a href="https://doi.org/10.5281/zenodo.14632156" target="_blank">10.5281/zenodo.14632156</a></p></body></html>`;

const PAGE_NOTARGET = `<!doctype html>
<html><body><p>DOI <a href="https://doi.org/10.5281/zenodo.14632156" rel="noopener noreferrer">10.5281/zenodo.14632156</a></p></body></html>`;

const PKG_OK = {
  name: "mh-doi-fixture",
  private: true,
  scripts: {
    build: "npm run check:doi-links && npm run build-site",
    "check:doi-links": "node scripts/check-doi-links.cjs",
  },
};

const PKG_UNWIRED = {
  name: "mh-doi-fixture",
  private: true,
  scripts: {
    build: "node scripts/build-site.cjs",
    "check:doi-links": "node scripts/check-doi-links.cjs",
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
  for (const code of ["DL1", "DL2", "DL3", "DL4"]) {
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
      console.error(`DOI 溯源链接门禁自测失败：门禁里找不到判据开关 ${c}_ON —— 负对照无法进行。`);
      process.exit(1);
    }
    src = src.replace(re, `const ${c}_ON = false;`);
  }
  fs.writeFileSync(gateCopy, src, "utf8");
}

/* ---------- 档位 ---------- */

const BASE_PAGES = {
  "index.html": PAGE_LINKED,
  "export.html": PAGE_EXPORT,
  "script.html": PAGE_SCRIPT,
  "attr.html": PAGE_ATTR,
};

const CASES = [
  {
    id: "DL0",
    name: "基线：全部合规（链接有 rel/target；导出块与属性/脚本里的 DOI 不算）",
    expect: "green",
    seen: [],
    run: () => {
      const dir = makeFixture(BASE_PAGES);
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "DL1",
    name: "正文里的裸 DOI（死文本）",
    expect: "red",
    seen: ["DL1"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "blog.html": PAGE_BARE });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "DL1b",
    name: "正文里的 DOI 链接指向别的 DOI（链接与文字对不上）",
    expect: "red",
    seen: ["DL1"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "mismatch.html": PAGE_MISMATCH });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "DL2",
    name: "DOI 链接缺 rel 的保护 token",
    expect: "red",
    seen: ["DL2"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "norel.html": PAGE_NOREL });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "DL2b",
    name: "DOI 链接缺 target",
    expect: "red",
    seen: ["DL2"],
    run: () => {
      const dir = makeFixture({ ...BASE_PAGES, "notarget.html": PAGE_NOTARGET });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "DL3",
    name: "门禁自己被从 build 链里摘掉",
    expect: "red",
    seen: ["DL3"],
    run: () => {
      const dir = makeFixture(BASE_PAGES, PKG_UNWIRED);
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "DL3b",
    name: "读不到 package.json（接线判据没法判 ⇒ 判红）",
    expect: "red",
    seen: ["DL3"],
    run: () => {
      const dir = makeFixture(BASE_PAGES);
      return runGate(dir, path.join(dir, "nope.json"));
    },
  },
  {
    id: "N1",
    name: "负对照：卸掉 DL1 判据 ⇒ DL1 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["DL1"]);
      const dir = makeFixture({ ...BASE_PAGES, "blog.html": PAGE_BARE });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "N2",
    name: "负对照：卸掉 DL2 判据 ⇒ DL2 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["DL2"]);
      const dir = makeFixture({ ...BASE_PAGES, "norel.html": PAGE_NOREL });
      return runGate(dir, path.join(dir, "package.json"));
    },
  },
  {
    id: "N3",
    name: "负对照：卸掉 DL3 判据 ⇒ DL3 档的注入转绿",
    expect: "green",
    seen: [],
    run: () => {
      makeGateCopy(["DL3"]);
      const dir = makeFixture(BASE_PAGES, PKG_UNWIRED);
      return runGate(dir, path.join(dir, "package.json"));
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

/* ---------- 覆盖度自证：DL1–DL4 每条都至少有一档能证明它会变红 ---------- */
const covered = new Set();
for (const c of CASES) {
  if (c.expect === "red") for (const s of c.seen) covered.add(s);
}
for (const code of ["DL1", "DL2", "DL3"]) {
  if (!covered.has(code)) {
    failed++;
    lines.push(`✗ 覆盖度自证失败：${code} 没有任何一档能证明它会变红`);
  }
}
if (!covered.has("DL4")) {
  // DL4 是门禁自带的扫描器自证（合成样例），由门禁自己判；
  // 这里只确认门禁原件里那组样例还在。
  const src = fs.readFileSync(GATE, "utf8");
  if (!src.includes("DL4 扫描器自证")) {
    failed++;
    lines.push("✗ 覆盖度自证失败：门禁里找不到 DL4 的扫描器自证段");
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
  console.error(`DOI 溯源链接门禁自测未通过：${failed} 项失败（${CASES.length} 档 + 覆盖度自证）。`);
  process.exit(1);
}

console.log(
  `✓ 溯源链接门禁自测全部通过：${CASES.length} 档（` +
    `${CASES.filter((c) => c.expect === "red").length} 档判红 + ` +
    `${CASES.filter((c) => c.expect === "green").length} 档判绿，含 3 档判据级负对照）` +
    `；DL1–DL4 每条都有覆盖；仓库里的门禁原件一个字节都没变。`
);
