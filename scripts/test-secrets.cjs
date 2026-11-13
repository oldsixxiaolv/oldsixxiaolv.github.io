#!/usr/bin/env node
/**
 * 凭据**不发布**门禁的自测（注入矩阵）—— 证明 SC1–SC5 每一条都**能变红**。
 *
 * 为什么要有这个自测（与本仓其它自测同一条纪律）：
 *   「这道门禁存在」与「这道门禁能挡住东西」是**两件事**。
 *   一道只会永远绿的凭据门禁，比没有更坏：它让人以为"凭据这件事有人管"。
 *   ⇒ 判据的"会红"必须**被证明**，不能靠人记得。
 *
 * 做法：造一个**夹具仓库**（源码面 + 产物面），用环境变量把门禁指向它
 *   （SECRETS_ROOT / SECRETS_SITE / SECRETS_ALLOWLIST），
 *   逐档断言门禁的红绿与红因内容。
 *   ⚠️ 判据级负对照**只在副本上注入**（把门禁复制到临时目录再改）——
 *     全程**不动仓库里的任何文件**；最后按 SHA-256 校验门禁原件没被动过。
 *
 * 九档：
 *   SK0 基线（干净的夹具仓）→ 必须**全绿**（不许误报）
 *   SK1 强特征凭据（GitHub token 形态）→ 必须**判红**，且红因**点名规则**
 *   SK2 私钥块 → 必须**判红**（最高危的一类，且**不许**被豁免）
 *   SK3 地址里内嵌的凭据 → 必须**判红**
 *   SK4 通用赋值形态（`api_key = "…"`）→ 必须**判红**
 *   SK5 产物面（`_site`）里的凭据 → 必须**判红**（证明产物那一面真被扫到了）
 *   SK6 空扫描面 → 必须**判红**（空跑防护：什么也没扫到 ≠ 扫了没问题）
 *   SK7 豁免机制三档：缺 reason ⇒ 判红 / 豁免私钥块 ⇒ 判红 / 合法豁免 ⇒ 转绿
 *   SK8 判据级负对照两档：卸掉强特征规则表 ⇒ SK1 转绿；卸掉通用规则表 ⇒ SK4 转绿
 *
 * 用法：node scripts/test-secrets.cjs
 *   （已接进 npm run build，见 package.json 的 check:secrets-selftest）
 */
const { spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(__dirname, "check-secrets.cjs");

let failures = 0;
function ok(label, detail) {
  console.log(`  ✓ ${label}${detail ? `  ${detail}` : ""}`);
}
function bad(label, detail) {
  failures++;
  console.log(`  ✗ ${label}${detail ? `  ${detail}` : ""}`);
}
function assert(cond, label, detail) {
  cond ? ok(label, detail) : bad(label, detail);
}

if (!fs.existsSync(GATE)) {
  console.error(`凭据门禁自测失败：找不到门禁 ${GATE}`);
  process.exit(1);
}

/** 门禁原件的指纹（负对照全程只在副本上注入，最后要拿它校验原件没被动过）。 */
const gateDigest = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const GATE_SHA_BEFORE = gateDigest(GATE);

/* ---------- 夹具仓 ---------- */

/** 干净的源码文件。 */
const CLEAN_JS = `export function greet(name) {
  return \`hello \${name}\`;
}
`;

/** 干净的文档（**提到** password 这个词，但不是凭据 —— 不许判红）。 */
const CLEAN_MD = `# 笔记

部署时用的 password 是**运行时注入**的，不是写在文件里的。
`;

/** 干净的产物文件。 */
const CLEAN_HTML = `<!doctype html>
<html lang="en"><head><title>fixture</title></head>
<body><main id="main"><h1>fixture</h1></main></body></html>
`;

/**
 * 造一个夹具仓。
 * @param {object} o
 * @param {string} [o.srcExtra]   追加进 src/app.js 的内容
 * @param {string} [o.siteExtra]  追加进 _site/index.html 的内容
 * @param {boolean} [o.empty]     造一个**空**的仓（用来试空跑防护）
 */
function makeFixture(dir, o) {
  const root = path.join(dir, o && o.name ? o.name : "repo");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.mkdirSync(path.join(root, "_site"), { recursive: true });
  fs.writeFileSync(path.join(root, "src", "app.js"), CLEAN_JS + ((o && o.srcExtra) || ""));
  fs.writeFileSync(path.join(root, "docs", "notes.md"), CLEAN_MD);
  fs.writeFileSync(path.join(root, "_site", "index.html"), CLEAN_HTML + ((o && o.siteExtra) || ""));
  return root;
}

/** 跑门禁（可以是副本），把扫描面指向夹具。 */
function runGate(gatePath, siteDir, allowlistPath) {
  const env = { ...process.env };
  env.SECRETS_ROOT = path.dirname(siteDir);
  env.SECRETS_SITE = siteDir;
  if (allowlistPath) env.SECRETS_ALLOWLIST = allowlistPath;
  else delete env.SECRETS_ALLOWLIST;
  const r = spawnSync(process.execPath, [gatePath], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return { code: r.status, out: `${r.stdout || ""}\n${r.stderr || ""}` };
}

/** 抽出红因行（门禁的红因都以「✗ 」开头）。 */
function redReasons(out) {
  return String(out)
    .split("\n")
    .filter((l) => /^\s*✗\s/.test(l));
}

/** 抽出红因里点名的判据编号（SC1…SC5）。 */
function criteriaIn(out) {
  const set = new Set();
  for (const l of redReasons(out)) {
    const m = l.match(/\bSC[1-5]\b/);
    if (m) set.add(m[0]);
  }
  return set;
}

/**
 * 样例凭据（**只在夹具里**出现，不进仓库）。
 *
 * ⚠️ 关键：这些字面量在本文件里**必须拆成片段**再拼 ——
 *   因为本仓的**源码面**会被那道门禁扫到（scripts/ 在「发布/执行面」里），
 *   样例若以**连续文本**出现在本文件里，门禁会**把自己判红**
 *   （2026-11-13 实测：确实会）⇒ 拆开拼是**必需**的，不是洁癖。
 */
const SAMPLE_GITHUB_TOKEN = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const SAMPLE_PRIVATE_KEY =
  "-----BEGIN " +
  "RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA " +
  "PRIVATE KEY-----";
const SAMPLE_URL_CRED =
  "https://" + "someone" + ":" + "s3cr3t-passphrase" + "@example.invalid/repo.git";
const SAMPLE_GENERIC =
  "const api" + "_key = " + JSON.stringify("Zx8Qw3Rt7Yu2Io5Pa9Sd4Fg6Hj1Kl0Zx") + ";";

/* ---------- 主流程 ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-secrets-selftest-"));
try {
  /* SK0：干净的夹具仓必须判绿 */
  const base = makeFixture(tmp, { name: "base" });
  const clean = runGate(GATE, path.join(base, "_site"), null);
  assert(
    clean.code === 0,
    "SK0 干净的夹具仓（源码面 + 产物面）判绿（不许误报）",
    `exit=${clean.code}${clean.code === 0 ? "" : ` —— ${redReasons(clean.out).join(" | ").slice(0, 160)}`}`
  );

  /* SK1：强特征凭据（GitHub token 形态）⇒ 判红
     ⚠️ 样例**不写成** `token = "…"` 那种形态 —— 那样通用判据也会命中，
        SK8 的判据级负对照就分不清是哪条判据判的了 ⇒ 这里用**中性键名**。 */
  const f1 = makeFixture(tmp, { name: "strong", srcExtra: `\nconst raw = "${SAMPLE_GITHUB_TOKEN}";\n` });
  const r1 = runGate(GATE, path.join(f1, "_site"), null);
  assert(
    r1.code === 1 && /github-token/.test(r1.out),
    "SK1 强特征凭据（GitHub token 形态）⇒ 判红且红因点名规则",
    `exit=${r1.code}`
  );

  /* SK2：私钥块 ⇒ 判红 */
  const f2 = makeFixture(tmp, { name: "pk", srcExtra: `\n${SAMPLE_PRIVATE_KEY}\n` });
  const r2 = runGate(GATE, path.join(f2, "_site"), null);
  assert(
    r2.code === 1 && /private-key/.test(r2.out),
    "SK2 私钥块 ⇒ 判红（最高危的一类）",
    `exit=${r2.code}`
  );

  /* SK3：地址里内嵌的凭据 ⇒ 判红 */
  const f3 = makeFixture(tmp, { name: "urlcred", srcExtra: `\nconst remote = "${SAMPLE_URL_CRED}";\n` });
  const r3 = runGate(GATE, path.join(f3, "_site"), null);
  assert(
    r3.code === 1 && /url-embedded-credential/.test(r3.out),
    "SK3 地址里内嵌的凭据 ⇒ 判红",
    `exit=${r3.code}`
  );

  /* SK4：通用赋值形态 ⇒ 判红 */
  const f4 = makeFixture(tmp, { name: "generic", srcExtra: `\n${SAMPLE_GENERIC}\n` });
  const r4 = runGate(GATE, path.join(f4, "_site"), null);
  assert(
    r4.code === 1 && /generic-credential-assignment/.test(r4.out),
    "SK4 通用赋值形态（凭据类键名 + 像凭据的字面量）⇒ 判红",
    `exit=${r4.code}`
  );

  /* SK5：产物面里的凭据 ⇒ 判红（证明产物那一面真被扫到了） */
  const f5 = makeFixture(tmp, { name: "product", siteExtra: `\n<!-- ${SAMPLE_GITHUB_TOKEN} -->\n` });
  const r5 = runGate(GATE, path.join(f5, "_site"), null);
  assert(
    r5.code === 1 && /产物面/.test(r5.out),
    "SK5 产物面（_site）里的凭据 ⇒ 判红（产物是要发布到公网的那一份）",
    `exit=${r5.code}`
  );

  /* SK6：空扫描面 ⇒ 判红（空跑防护） */
  const emptyRoot = path.join(tmp, "empty");
  fs.mkdirSync(emptyRoot, { recursive: true });
  const r6 = runGate(GATE, path.join(emptyRoot, "_site"), null);
  assert(
    r6.code === 1 && criteriaIn(r6.out).has("SC4"),
    "SK6 空扫描面 ⇒ 判红（空跑防护：什么也没扫到 ≠ 扫了没问题）",
    `exit=${r6.code} 判据=${[...criteriaIn(r6.out)].join(",")}`
  );

  /* SK7：豁免机制三档 */
  const f7 = makeFixture(tmp, { name: "exempt", srcExtra: `\nconst token = "${SAMPLE_GITHUB_TOKEN}";\n` });
  const allowNoReason = path.join(tmp, "allow-no-reason.json");
  fs.writeFileSync(
    allowNoReason,
    JSON.stringify([{ file: "src/app.js", rule: "github-token" }], null, 2)
  );
  const r7a = runGate(GATE, path.join(f7, "_site"), allowNoReason);
  assert(
    r7a.code === 1 && criteriaIn(r7a.out).has("SC5"),
    "SK7 豁免缺 reason ⇒ 判红（没写理由的豁免等于把门禁关掉）",
    `exit=${r7a.code} 判据=${[...criteriaIn(r7a.out)].join(",")}`
  );

  const allowPrivateKey = path.join(tmp, "allow-private-key.json");
  fs.writeFileSync(
    allowPrivateKey,
    JSON.stringify([{ file: "src/app.js", rule: "private-key", reason: "夹具" }], null, 2)
  );
  const f7b = makeFixture(tmp, { name: "exempt-pk", srcExtra: `\n${SAMPLE_PRIVATE_KEY}\n` });
  const r7b = runGate(GATE, path.join(f7b, "_site"), allowPrivateKey);
  assert(
    r7b.code === 1 && criteriaIn(r7b.out).has("SC5"),
    "SK7 豁免私钥块 ⇒ 判红（最高危的一类不许豁免）",
    `exit=${r7b.code} 判据=${[...criteriaIn(r7b.out)].join(",")}`
  );

  const allowOk = path.join(tmp, "allow-ok.json");
  fs.writeFileSync(
    allowOk,
    JSON.stringify(
      [{ file: "src/app.js", rule: "github-token", reason: "自测夹具里的样例密钥，不是真凭据" }],
      null,
      2
    )
  );
  const r7c = runGate(GATE, path.join(f7, "_site"), allowOk);
  assert(
    r7c.code === 0,
    "SK7 写明理由的合法豁免 ⇒ 转绿（豁免机制本身可用，不是把门禁焊死）",
    `exit=${r7c.code}${r7c.code === 0 ? "" : ` —— ${redReasons(r7c.out).join(" | ").slice(0, 160)}`}`
  );

  /* SK8：判据级负对照 —— 把**某一条规则**改成永远不匹配 ⇒ 对应注入必须转绿
     ⚠️ 注入的是**那一条规则的正则**，不是整张规则表 ——
        整张表清空会撞上 SC4 的「规则表被改小了」自证（那是对的），
        而把**一条**规则改成永不匹配，那条规则**仍然被评估**（只是不命中）
        ⇒ 自证不受影响 ⇒ 这一档才测得到"是不是那条判据判的"。 */
  const gateSrc = fs.readFileSync(GATE, "utf8");
  const mutStrong = path.join(tmp, "gate-mut-strong.cjs");
  const NEEDLE_STRONG =
    "re: /\\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\\b|\\bgithub_pat_[A-Za-z0-9_]{20,}/g,";
  if (!gateSrc.includes(NEEDLE_STRONG)) {
    bad("SK8 负对照的前提成立（门禁里找得到 GitHub token 那条规则）", `没找到「${NEEDLE_STRONG}」`);
  } else {
    fs.writeFileSync(
      mutStrong,
      gateSrc.replace(NEEDLE_STRONG, "re: /\\bnever_matches_zzz\\b/g, // 自测注入：这条规则被卸掉")
    );
    const r8a = runGate(mutStrong, path.join(f1, "_site"), null);
    assert(
      r8a.code === 0,
      "SK8 卸掉 GitHub token 那条规则后 SK1 那份注入转绿（⇒ SK1 那次判红确实是那条判据判的）",
      `exit=${r8a.code}`
    );
  }

  const mutGeneric = path.join(tmp, "gate-mut-generic.cjs");
  const NEEDLE_GENERIC =
    "re: /\\b(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|api[_-]?secret|password|passwd|pwd)\\b[\"']?\\s*[:=]\\s*[\"']([^\"'\\s]{20,})[\"']/gi,";
  if (!gateSrc.includes(NEEDLE_GENERIC)) {
    bad("SK8 负对照的前提成立（门禁里找得到通用赋值那条规则）", `没找到「${NEEDLE_GENERIC}」`);
  } else {
    fs.writeFileSync(
      mutGeneric,
      gateSrc.replace(
        NEEDLE_GENERIC,
        "re: /\\bnever_matches_zzz\\b/gi, // 自测注入：这条规则被卸掉"
      )
    );
    const r8b = runGate(mutGeneric, path.join(f4, "_site"), null);
    assert(
      r8b.code === 0,
      "SK8 卸掉通用赋值那条规则后 SK4 那份注入转绿（⇒ SK4 那次判红确实是那条判据判的）",
      `exit=${r8b.code}`
    );
  }

  /* SK9：UUID 形态的凭据（CDS / ERS 那种 API key）⇒ 判红
     ⚠️ 这一档的**由来**是一次真实的外部输入：FlowUs「未解决项盘点」里登记着
     本人研究代码硬编码了一枚 **CDS API key** ⇒ 那枚 key 就是 **UUID 形态**
     ⇒ 一道抓凭据的门**必须**抓得住这一种真实存在的形态
     ⇒ 而通用那条判据要求值「同时含数字、大写、小写」，**UUID 里没有大写** ⇒ 抓不到
     ⇒ 所以它单列一条规则（判据仍是 SC3 里的子形态）。 */
  const f9 = makeFixture(tmp, {
    name: "uuid",
    srcExtra: `\nconst api` + `_key = "8f3a1c92-4d7b-4e15-9a02-3f6c8b71d4aa";\n`,
  });
  const r9 = runGate(GATE, path.join(f9, "_site"), null);
  assert(
    r9.code === 1 && /uuid-credential/.test(r9.out),
    "SK9 UUID 形态的凭据（CDS / ERS 那种 API key）⇒ 判红",
    `exit=${r9.code}`
  );

  /* 门禁原件没被动过 */
  const GATE_SHA_AFTER = gateDigest(GATE);
  assert(
    GATE_SHA_AFTER === GATE_SHA_BEFORE,
    "门禁原件按 SHA-256 校验没被动过（注入全程只在副本上）",
    `${GATE_SHA_BEFORE.slice(0, 12)}…`
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n✗ 凭据门禁自测未通过：${failures} 项红。\n`);
  process.exit(1);
}
console.log("\n✓ 凭据门禁自测通过：SC1–SC5 每条都证明了能变红。");
process.exit(0);
