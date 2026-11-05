#!/usr/bin/env node
/**
 * 沙箱依赖闭包门禁自测 —— 证明「判据 SB1–SB4 真的还活着」不是一句空话。
 *
 * 这道自测要回答的问题只有一个：**判据会不会悄悄失效**。
 * 做法（与本仓其它自测同一套）：
 *   ① 每条判据至少有一档**注入**证明它会变红；
 *   ② 每条判据至少有一档**判据级负对照**（卸掉该判据 ⇒ 同一注入转绿），
 *      证明「红」确实来自那一条判据，而不是来自别处；
 *   ③ 至少有一档**必须判绿**（合成替身、注释里的字样……）⇒ 守住「不许假红」；
 *   ④ **注入只做在副本上**（自证：仓里的真文件一个字节都没变）。
 *
 * ⚠️ **夹具怎么搭**（这里有个坑，值得写下来）：
 *   门禁用 `ROOT = path.resolve(__dirname, "..")` 定位仓根 ⇒ 把门禁副本放在
 *   `<临时目录>/scripts/` 下，ROOT 就**自动**变成那个临时目录 ⇒ 门禁会扫
 *   `<临时目录>/scripts/test-*.cjs` ⇒ 注入打进副本，仓里干干净净。
 *   ⚠️ 夹具里 site.js 的**同层依赖**必须一起搬（否则门禁副本自己先崩，红因不纯）
 *   ⇒ 这里搬的是 **`src/_data/` ＋ `src/*.cjs` ＋ `scripts/lib/`** 三块，
 *   **不是**一份手写的依赖清单 —— 否则本自测自己就会重演 D131 那个「清单会漏」的坑。
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(__dirname, "check-sandbox-closure.cjs");
const TOOL = path.join(__dirname, "lib", "site-closure.cjs");
const SITE_JS_REL = path.join("src", "_data", "site.js");

const CRITERIA = ["SB1", "SB2", "SB3", "SB4"];

/* ---------- 小工具 ---------- */

function hashOf(dir) {
  const h = crypto.createHash("sha256");
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        h.update(path.relative(dir, p));
        h.update(fs.readFileSync(p));
      }
    }
  };
  walk(dir);
  return h.digest("hex");
}

function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

function mutate(file, fn) {
  const before = fs.readFileSync(file, "utf8");
  const after = fn(before);
  if (after === before) {
    console.error(`✗ 自测注入失败：${path.basename(file)} 改不动（破坏没打上，这一档会假绿）。`);
    process.exit(1);
  }
  fs.writeFileSync(file, after);
}

/* ---------- 夹具 ---------- */

/** 全仓 test-*.cjs（门禁的扫描面） */
const TEST_FILES = fs
  .readdirSync(path.join(ROOT, "scripts"))
  .filter((f) => /^test-.*\.cjs$/.test(f))
  .sort();

function buildFixture(id) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `mh-sb-${id}-`));
  // scripts/lib/（含被测工具与 identity.cjs）、src/_data/、src/*.cjs（共享模块）
  copyTree(path.join(ROOT, "scripts", "lib"), path.join(root, "scripts", "lib"));
  copyTree(path.join(ROOT, "src", "_data"), path.join(root, "src", "_data"));
  for (const f of fs.readdirSync(path.join(ROOT, "src")).filter((x) => x.endsWith(".cjs"))) {
    fs.copyFileSync(path.join(ROOT, "src", f), path.join(root, "src", f));
  }
  // 门禁副本 ⇒ ROOT 自动变成 root
  fs.copyFileSync(GATE, path.join(root, "scripts", "check-sandbox-closure.cjs"));
  // 扫描面：全仓 test-*.cjs
  for (const f of TEST_FILES) {
    fs.copyFileSync(path.join(ROOT, "scripts", f), path.join(root, "scripts", f));
  }
  return {
    root,
    gate: path.join(root, "scripts", "check-sandbox-closure.cjs"),
    tool: path.join(root, "scripts", "lib", "site-closure.cjs"),
    scriptsDir: path.join(root, "scripts"),
  };
}

function runGate(fx) {
  const r = spawnSync(process.execPath, [fx.gate], { encoding: "utf8" });
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}` };
}

/**
 * 从输出里抽出**实际报出来的**判据编号。
 * ⚠️ 只认红因**标签行**（`  · SBx：…`）—— 不能满篇搜 `SB[0-9]`：
 *   门禁的提示文字里会**提到别的判据**（例如「扫描面被收窄会让 SB1 恒绿」），
 *   满篇搜会把那句**说明**当成「SB1 报了」⇒ 红因归属就判错了。
 */
function critsIn(out) {
  const set = new Set();
  for (const m of out.matchAll(/^\s*·\s*(SB[0-9]+)：/gm)) set.add(m[1]);
  return set;
}

/* ---------- 注入动作 ---------- */

const INJECT = {
  /** SB1：某个沙箱里多出一处**手工**的真源 site.js 副本。 */
  handRolledCopy: (fx) => {
    const target = path.join(fx.scriptsDir, "test-sandbox-closure.cjs");
    mutate(
      target,
      (t) =>
        t.replace(
          'const { spawnSync } = require("child_process");',
          'const { spawnSync } = require("child_process");\n' +
            'const __p = require("path");\n' +
            'function __handRoll() {\n' +
            '  fs.copyFileSync(__p.join(__dirname, "..", "src", "_data", "site.js"),\n' +
            '    __p.join(__dirname, "..", "src", "_data", "site.js"));\n' +
            '}\n'
        )
    );
  },

  /** SB1：把已经收口的沙箱改回手工维护副本清单。 */
  revertToHandRoll: (fx) => {
    const target = path.join(fx.scriptsDir, "test-image-assets.cjs");
    mutate(
      target,
      (t) =>
        t.replace(
          'copyClosureInto(dir, ["src/_data/site.js"]);',
          'fs.copyFileSync(SITE_JS, path.join(dir, "src", "_data", "site.js"));\n' +
            '  fs.copyFileSync(SITE_JS, path.join(dir, "src", "_data", "site.js"));'
        )
    );
  },

  /** SB2：工具的闭包多算了一个**无关**的文件（超集）⇒ 与独立实现不一致 ⇒ 纯 SB2。 */
  supersetClosure: (fx) => {
    mutate(
      fx.tool,
      (t) =>
        t.replace(
          "  return {\n    files: [...files].sort(),",
          "  files.add(path.normalize(\"scripts/lib/site-closure.cjs\"));\n  return {\n    files: [...files].sort(),"
        )
    );
  },

  /** 判绿档：工具把闭包的**顺序**打乱 ⇒ 集合没变 ⇒ 仍判绿（SB2 比的是集合，不是顺序）。 */
  reverseClosureOrder: (fx) => {
    mutate(
      fx.tool,
      (t) => t.replace("    files: [...files].sort(),", "    files: [...files].sort().reverse(),")
    );
  },

  /** SB3：复制时只搬入口文件、不搬闭包成员 ⇒ require 副本必然抛错。 */
  breakCopy: (fx) => {
    mutate(
      fx.tool,
      (t) =>
        t.replace(
          "  const copied = [];\n  for (const rel of [...closure].sort()) {",
          "  const copied = [];\n  for (const rel of entryRels.map((e) => path.normalize(e))) {"
        )
    );
  },

  /** SB4：把扫描面收窄（门禁只扫一个文件 ⇒ SB1 恒绿）。 */
  narrowScan: (fx) => {
    mutate(
      fx.gate,
      (t) =>
        t.replace(
          '  .filter((f) => /^test-.*\\.cjs$/.test(f))\n  .sort();',
          '  .filter((f) => /^test-sandbox-closure\\.cjs$/.test(f))\n  .sort();'
        )
    );
  },

  /** SB4：所有沙箱都不再用共享工具（收口变空）。 */
  dropAllUsers: (fx) => {
    for (const f of TEST_FILES) {
      const p = path.join(fx.scriptsDir, f);
      if (!fs.existsSync(p)) continue;
      const t = fs.readFileSync(p, "utf8");
      const next = t.replace(
        'const { copyClosureInto } = require("./lib/site-closure.cjs");\n',
        ""
      );
      if (next !== t) fs.writeFileSync(p, next);
    }
  },

  /** 判绿档：合成替身 site.js（不 require 任何东西）+ 注释里出现 site.js 字样。 */
  syntheticSite: (fx) => {
    const target = path.join(fx.scriptsDir, "test-sandbox-closure.cjs");
    fs.writeFileSync(
      target,
      `/* 这里提到 src/_data/site.js 只是注释，不该被判红 */\n` +
        `const SITE_SRC = [\n  'module.exports = { url: "https://example.invalid" };',\n].join("\\n");\n` +
        `const fs = require("fs");\n` +
        `const path = require("path");\n` +
        `function writeSynthetic(dir) {\n` +
        `  fs.writeFileSync(path.join(dir, "src", "_data", "site.js"), SITE_SRC);\n` +
        `}\n` +
        `void writeSynthetic;\n`
    );
  },
};

/* ---------- 档位矩阵 ---------- */

const CASES = [
  { id: "SC0", note: "基线：收口后的仓真身", expect: "green" },
  { id: "SC1", note: "沙箱里多一处手工真源副本 ⇒ SB1", expect: "red", crit: "SB1", inject: "handRolledCopy" },
  { id: "SC2", note: "已收口的沙箱改回手工副本 ⇒ SB1", expect: "red", crit: "SB1", inject: "revertToHandRoll" },
  { id: "SC3", note: "工具的闭包多算一个无关文件（超集）⇒ SB2", expect: "red", crit: "SB2", inject: "supersetClosure" },
  { id: "SC4", note: "复制时不带闭包成员 ⇒ 副本 require 抛错 ⇒ SB3", expect: "red", crit: "SB3", inject: "breakCopy" },
  { id: "SC5", note: "扫描面被收窄 ⇒ SB4", expect: "red", crit: "SB4", inject: "narrowScan" },
  { id: "SC6", note: "所有沙箱都不再用共享工具 ⇒ SB4", expect: "red", crit: "SB4", inject: "dropAllUsers" },
  { id: "SC7", note: "合成替身 site.js ＋ 注释里提到它 ⇒ 必须判绿（不许假红）", expect: "green", inject: "syntheticSite" },
  { id: "SC8", note: "闭包顺序被打乱（集合没变）⇒ 必须判绿（SB2 比的是集合）", expect: "green", inject: "reverseClosureOrder" },
];

/* 判据级负对照：卸掉该判据 ⇒ 同一注入转绿（证明红来自那一条判据） */
const NEG_CASES = [
  { id: "SC9", crit: "SB1", inject: "handRolledCopy" },
  { id: "SC10", crit: "SB2", inject: "supersetClosure" },
  { id: "SC11", crit: "SB3", inject: "breakCopy" },
  { id: "SC12", crit: "SB4", inject: "narrowScan" },
];

/* ---------- 执行 ---------- */

let failures = 0;
const seenCriteria = new Set();
const realHashBefore = hashOf(path.join(ROOT, "scripts"));

for (const c of CASES) {
  const fx = buildFixture(c.id.toLowerCase());
  if (c.inject) INJECT[c.inject](fx);
  const r = runGate(fx);
  const got = critsIn(r.out);

  if (c.expect === "green") {
    if (r.code !== 0) {
      console.error(`✗ ${c.id}（${c.note}）：应当判绿，实测 exit ${r.code}`);
      console.error(r.out.split("\n").map((l) => `    ${l}`).join("\n"));
      failures++;
    } else {
      console.log(`✓ ${c.id}（${c.note}）：判绿`);
    }
  } else {
    if (r.code === 0) {
      console.error(`✗ ${c.id}（${c.note}）：应当判红，实测 exit 0（**空跑**）`);
      failures++;
    } else if (!got.has(c.crit)) {
      console.error(
        `✗ ${c.id}（${c.note}）：红了，但没有出现判据 ${c.crit} —— ` +
          `红因归属不对（实测出现的判据：${[...got].join(" / ") || "无"}）`
      );
      failures++;
    } else {
      const unexpected = [...got].filter((x) => x !== c.crit);
      if (unexpected.length) {
        console.error(
          `✗ ${c.id}（${c.note}）：红因不纯 —— 期望只有 ${c.crit}，实测还有 ${unexpected.join(" / ")}`
        );
        console.error(r.out.split("\n").map((l) => `    ${l}`).join("\n"));
        failures++;
      } else {
        seenCriteria.add(c.crit);
        console.log(`✓ ${c.id}（${c.note}）：判红，且只报 ${c.crit}`);
      }
    }
  }
  fs.rmSync(fx.root, { recursive: true, force: true });
}

/* ---------- 判据级负对照 ---------- */

for (const n of NEG_CASES) {
  const fx = buildFixture(n.id.toLowerCase());
  INJECT[n.inject](fx);
  // 卸掉该判据的开关
  mutate(fx.gate, (t) => {
    const next = t.replace(`const ${n.crit}_ON = true;`, `const ${n.crit}_ON = false;`);
    if (next === t) {
      console.error(`✗ 负对照失败：门禁副本里改不到 ${n.crit}_ON（破坏没打上，这一档会假绿）。`);
      process.exit(1);
    }
    return next;
  });
  const r = runGate(fx);
  if (r.code !== 0) {
    console.error(
      `✗ 负对照 ${n.id}（卸掉 ${n.crit} 后同一注入应当转绿）：实测仍 exit ${r.code} —— ` +
        `这条红**不是**来自 ${n.crit}（红因归属不纯）`
    );
    console.error(r.out.split("\n").map((l) => `    ${l}`).join("\n"));
    failures++;
  } else {
    console.log(`✓ ${n.id}（负对照：卸掉 ${n.crit} 后同一注入转绿）`);
  }
  fs.rmSync(fx.root, { recursive: true, force: true });
}

/* ---------- 覆盖度自证 ---------- */

const gateSrc = fs.readFileSync(GATE, "utf8");
const parsedCrits = new Set();
for (const m of gateSrc.matchAll(/\bfail\(\s*"(SB[0-9]+)"/g)) parsedCrits.add(m[1]);
const parsedSorted = [...parsedCrits].sort().join(",");
const staticSorted = [...CRITERIA].sort().join(",");
if (parsedSorted !== staticSorted) {
  console.error(`✗ 覆盖度自证：门禁解析出的判据集合 {${parsedSorted}} != 静态清单 {${staticSorted}}`);
  failures++;
} else {
  console.log(`✓ 覆盖度自证：门禁解析出的判据集合 == 静态清单 {${staticSorted}}`);
}

const noCase = CRITERIA.filter((c) => !seenCriteria.has(c));
if (noCase.length) {
  console.error(`✗ 覆盖度自证：这些判据没有任何一档证明它们会变红：${noCase.join(" / ")}`);
  failures++;
} else {
  console.log(`✓ 覆盖度自证：${CRITERIA.length} 条判据都至少有一档证明它们会变红`);
}

/* ---------- 自证：仓里的真文件一个字节都没变 ---------- */

const realHashAfter = hashOf(path.join(ROOT, "scripts"));
if (realHashBefore !== realHashAfter) {
  console.error("✗ 自测改了仓里的真文件（scripts/ 的哈希变了）—— 注入必须全部打在副本上");
  failures++;
} else {
  console.log("✓ 自证：仓里的 scripts/ 一个字节都没变（全部注入打在临时副本上）");
}

/* ---------- 汇总 ---------- */

if (failures) {
  console.error(`\n沙箱依赖闭包门禁自测未通过：${failures} 处问题。`);
  process.exit(1);
}
console.log(
  `\n沙箱依赖闭包门禁自测全部通过：${CASES.length} 档（` +
    `${CASES.filter((c) => c.expect === "red").length} 档判红 · ` +
    `${CASES.filter((c) => c.expect === "green").length} 档判绿）＋ ` +
    `${NEG_CASES.length} 档判据级负对照；${CRITERIA.length} 条判据全部至少有一档证明会变红。`
);
