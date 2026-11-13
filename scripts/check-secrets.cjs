#!/usr/bin/env node
/**
 * 凭据**不发布**门禁 —— 守"公开发布的字节里不许有凭据"这件事。
 *
 * 为什么要有这道门禁（这不是假想，是一次实测出来的缺口）：
 *   2026-11-12 场次实测：本仓（**公开**仓、产物发布到公网域名）里
 *   `src/` 与 `eleventy.config.js` **确实没有**任何硬编码凭据（grep 全空）——
 *   但**全仓没有任何一道门禁守着这一格**。
 *   ⇒ 「今天恰好没有」与「明天也不会有」之间，**没有任何机制**。
 *
 *   而这一格一旦破，后果与别的缺陷不是一个量级：
 *   · 本仓**源码仓即发布仓**（GitHub 公开）⇒ 凭据进仓 = 凭据公开，
 *     即使事后清理 git 历史，**凭据本身已经泄露过**（轮换是必须的，删历史不是）；
 *   · 本仓的产物 `_site/` **发布到公网域名** ⇒ 凭据进产物 = 凭据进 CDN 缓存，
 *     同样撤不回。
 *   ⇒ 上一场次记下的那条候选（「凭据**不发布**」的本地扫描）就是这件事。
 *
 * ⚠️ 与 GitHub 自带的两件东西的关系（**别把两者当同一件事**；2026-11-13 一手核实：
 *   docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning
 *   与 .../introduction/about-push-protection）：
 *   · **secret scanning** —— 公开仓**自动、免费**跑，但扫的是**已经推上去的提交**；
 *   · **push protection for users** —— 在 GitHub.com 上针对**个人账号**，**默认开启**，
 *     原文："Stops you from pushing secrets to public repositories on GitHub"
 *     ⇒ 本仓 push 那一刻它会**拦**（只认它自己的模式集）。
 *   ⇒ 所以「未 push 的提交」那一段的**准确**说法是
 *     「**GitHub 在 push 那一刻会拦**」，**不是**「没人管」；
 *     而本门禁**独占**的价值在另外两段：
 *       ① **build 产物** —— 要发布到公网域名的那一份，**GitHub 根本看不到**
 *          （它扫的是 git 仓里的字节，不是 `_site/`）；
 *       ② **在 push 之前就报** —— 比 push 时的拦截更快一个来回，
 *          且不受 GitHub 模式集的限制。
 *   ⇒ ⇒ **本门禁与 GitHub 的那两件是「重叠但不同侧重」，不是重复建设。**
 *
 * 五条判据：
 *   SC1 **强特征凭据** —— 厂商/协议层面的**高置信度**形态：
 *       私钥块 / AWS access key id / GitHub token / OpenAI 形态密钥 / Slack token /
 *       Google API key / Stripe live key / npm token / JWT。
 *       扫描面：**仓库源码面 + 产物面**（两份都扫）。
 *   SC2 **URL 内嵌凭据** —— 把凭据塞进**地址**里的形态（`@` 之前带一段
 *       `用户名:口令` 这样的组合）；含 npm 锁文件里的 `resolved` 地址、
 *       git remote 里的 token。
 *       ⚠️ 本文件里**不写**那个形态的样例字面量 —— 写了**本门禁会把自己判红**
 *       （2026-11-13 实测：确实判红了，而且是门禁的头一段注释触发的）⇒
 *       那是门禁在正常工作，不是误报。
 *       扫描面：**仓库源码面 + 产物面**。
 *   SC3 **通用赋值形态** —— `api_key = "…"` / `password: "…"` 这种**自造**的形态。
 *       ⚠️ 它的**误报风险最高** ⇒ 判据很紧：值须 **≥ 20 字符**、字符集受限、
 *         且**同时**含数字与大写字母与小写字母（像 `color-selftest-50`
 *         这种 CSS token 名不会命中；`never-migrate-me` 这种纯小写口令也不会命中）。
 *       扫描面：**会被发布或执行的那部分**（`src/` / `scripts/` / `.github/` /
 *         `eleventy.config.js`）**＋ 产物面** ⇒ 散文与文档里提到 "password" 不判红。
 *   SC4 **空跑防护** —— 「什么也没扫到」与「扫了、没问题」必须能分开：
 *       扫描面（源码面 / 产物面）非空、规则条数达标、**至少有一条规则真的被评估过**。
 *   SC5 **豁免机制** —— 确实需要豁免时（假阳性 / 测试夹具里的样例密钥），
 *       豁免必须写在 `scripts/secrets-allowlist.json` 里，**每条都要写明理由**；
 *       豁免条数有上限；**私钥块那一类不许豁免**（那是最高危的一类）。
 *
 * ⚠️ 诚实边界（写清楚才算数 —— 这条门禁**不是**全功能的密钥扫描器）：
 *   · 只抓**高置信度形态**。低熵 / 自定义格式 / 分片拼接的凭据**不在覆盖内**。
 *   · 只扫**文本**文件（二进制与超大文件跳过）。
 *   · **不查 git 历史**（历史里已推的提交由 GitHub 的 secret scanning 负责）。
 *   · 「没命中」**不等于**「没有凭据」⇒ 通过文案必须这么写，不许说成"安全"。
 *
 * 环境变量（**只给自测注入用**，日常跑不该设）：
 *   SECRETS_ROOT      —— 要扫的仓库根（默认 = 仓根）
 *   SECRETS_SITE      —— 要扫的产物目录（默认 = <root>/_site；不存在则该面为空）
 *   SECRETS_ALLOWLIST —— 豁免清单路径（默认 = scripts/secrets-allowlist.json）
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SCAN_ROOT = process.env.SECRETS_ROOT ? path.resolve(process.env.SECRETS_ROOT) : ROOT;
const SITE = process.env.SECRETS_SITE
  ? path.resolve(process.env.SECRETS_SITE)
  : path.join(SCAN_ROOT, "_site");
const ALLOWLIST_PATH = process.env.SECRETS_ALLOWLIST
  ? path.resolve(process.env.SECRETS_ALLOWLIST)
  : path.join(__dirname, "secrets-allowlist.json");

/* ---------- 扫描面 ---------- */

/** 扫描时跳过的目录（**逐条写明理由**，不留"顺手"的排除）。 */
const SKIP_DIRS = new Map([
  [".git", "git 对象库不是发布面"],
  ["node_modules", "第三方依赖不是本站的字节（且已被锁文件与依赖门禁覆盖）"],
  ["_site_dev", "开发期产物目录，不发布"],
  ["__pycache__", "Python 字节码缓存"],
  [".cache", "工具缓存"],
]);

/** 跳过读取的文件类型（二进制 / 超大）。 */
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svgz", ".bmp", ".tiff",
  ".pdf", ".zip", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".tar",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".mp3", ".mp4", ".mov", ".avi", ".webm", ".wav",
  ".npy", ".npz", ".h5", ".hdf", ".nc", ".parquet", ".sqlite", ".db",
]);

/** 单个文件超过这个大小就不读（产物里有大图 / 大数据集是常态）。 */
const MAX_FILE_BYTES = 4 * 1024 * 1024;

/**
 * 「会被发布或执行」的那部分源码 —— SC3（通用赋值形态）只扫这里。
 *
 * 为什么不给文档 / 散文扫：那里出现 `password` / `api_key` 这类词**是叙述**，
 * 不是配置 ⇒ 扫它就是制造假红（假红一旦成习惯，门禁就失去价值）。
 */
const EXEC_FACE_PREFIXES = ["src/", "scripts/", ".github/"];
const EXEC_FACE_FILES = ["eleventy.config.js"];

function isExecFace(relPath) {
  const p = relPath.split(path.sep).join("/");
  return EXEC_FACE_FILES.includes(p) || EXEC_FACE_PREFIXES.some((pre) => p.startsWith(pre));
}

/* ---------- 规则 ---------- */

/**
 * SC1 / SC2：强特征形态。
 * 每条规则都带 `id`（豁免清单要用它指认）与 `label`（红因要说清是什么）。
 * ⚠️ 全部是**高置信度**形态：宁可漏，也不制造假红。
 */
const STRONG_RULES = [
  {
    id: "private-key",
    label: "私钥块",
    re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
    noExempt: true,
  },
  {
    id: "aws-access-key-id",
    label: "AWS access key id",
    re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    id: "github-token",
    label: "GitHub token",
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  },
  {
    id: "openai-style-key",
    label: "OpenAI 形态的密钥",
    re: /\bsk-(?:proj-)?[A-Za-z0-9]{24,}\b/g,
  },
  {
    id: "slack-token",
    label: "Slack token",
    re: /\bxox[baprs]-[A-Za-z0-9-]{12,}/g,
  },
  {
    id: "google-api-key",
    label: "Google API key",
    re: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: "stripe-live-key",
    label: "Stripe live key",
    re: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}/g,
  },
  {
    id: "npm-access-token",
    label: "npm access token",
    re: /\bnpm_[A-Za-z0-9]{30,}\b/g,
  },
  {
    id: "jwt",
    label: "JWT",
    re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  },
  {
    id: "url-embedded-credential",
    label: "URL 里内嵌的凭据",
    re: /:\/\/[^/\s:@"'`]+:[^/\s@"'`]+@/g,
  },
];

/**
 * SC3：通用赋值形态。
 *
 * 判据很紧（这三条缺一不可）：
 *   ① 键名是凭据类的词（api_key / secret / token / password …）；
 *   ② 值是**引号里的字面量**，长度 ≥ 20，字符集受限（不允许空格）；
 *   ③ 值**同时**含数字、大写字母、小写字母。
 * ⇒ 像 `TOKEN = "color-selftest-50"`、`password: 'never-migrate-me'` 这类
 *   **不是凭据**的字面量一律不命中（实测本仓就有这两条，见 D136 的验收记录）。
 */
const GENERIC_RULES = [
  {
    id: "generic-credential-assignment",
    label: "凭据类键名被赋了一个像凭据的字面量",
    re: /\b(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|api[_-]?secret|password|passwd|pwd)\b["']?\s*[:=]\s*["']([^"'\s]{20,})["']/gi,
    valueCheck: (v) =>
      /^[A-Za-z0-9_\-+/=.]+$/.test(v) &&
      /[0-9]/.test(v) &&
      /[A-Z]/.test(v) &&
      /[a-z]/.test(v),
  },
  {
    /**
     * UUID 形态的凭据（CDS / ERS 那种 API key 就是一串 UUID）。
     *
     * 为什么单独一条：上面那条要求值**同时**含数字、大写、小写 ⇒
     * 而 UUID 里**只有小写十六进制与数字** ⇒ 上面那条**抓不到**它。
     * ⇒ 实测依据：FlowUs「未解决项盘点」里登记着本人研究代码
     *   （`test/Code/test.py`）**硬编码了一个 CDS API key** ⇒ 那枚 key 就是 UUID 形态
     *   ⇒ 一道要抓凭据的门，**必须**抓得住这一种真实存在的形态。
     * 精度：要求**整个值**就是 UUID（引号紧跟）⇒ 不会命中「句子里提到某个 UUID」那种情形。
     */
    id: "uuid-credential",
    label: "凭据类键名被赋了一个 UUID 形态的值（CDS / ERS 那种 API key）",
    re: /\b(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|api[_-]?secret|password|passwd|pwd)\b["']?\s*[:=]\s*["']([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})["']/g,
  },
];

/* ---------- 豁免清单（SC5） ---------- */

/** 豁免条数上限（不是"越多越好"，是"越少说明门禁越好"）。 */
const MAX_EXEMPTIONS = 20;

/**
 * 读豁免清单。
 * @returns {{entries:Array,problems:Array}}
 */
function readAllowlist() {
  const entries = [];
  const problems = [];
  if (!fs.existsSync(ALLOWLIST_PATH)) return { entries, problems };
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(ALLOWLIST_PATH, "utf8"));
  } catch (e) {
    problems.push(`豁免清单读不出来（JSON 解析失败）：${e.message}`);
    return { entries, problems };
  }
  if (!Array.isArray(raw)) {
    problems.push("豁免清单必须是一个数组（每条一个豁免对象）。");
    return { entries, problems };
  }
  if (raw.length > MAX_EXEMPTIONS) {
    problems.push(
      `豁免清单有 ${raw.length} 条，超过上限 ${MAX_EXEMPTIONS} 条 —— ` +
        `豁免越少说明门禁越准；真需要这么多豁免，说明该改的是判据而不是清单。`
    );
  }
  raw.forEach((e, i) => {
    if (!e || typeof e !== "object") {
      problems.push(`豁免清单第 ${i + 1} 条不是一个对象。`);
      return;
    }
    if (!e.file || typeof e.file !== "string") {
      problems.push(`豁免清单第 ${i + 1} 条缺 file。`);
      return;
    }
    if (!e.rule || typeof e.rule !== "string") {
      problems.push(`豁免清单第 ${i + 1} 条缺 rule（要指认被豁免的是哪一条规则）。`);
      return;
    }
    if (!e.reason || typeof e.reason !== "string" || !e.reason.trim()) {
      problems.push(
        `豁免清单第 ${i + 1} 条（${e.file} · ${e.rule}）缺 reason —— ` +
          `「为什么这条不是凭据」必须写出来；没写理由的豁免等于把门禁关掉。`
      );
      return;
    }
    entries.push(e);
  });
  return { entries, problems };
}

/** 这条规则允不允许被豁免（私钥块那一类不许）。 */
function ruleExemptable(ruleId) {
  const rule = STRONG_RULES.find((r) => r.id === ruleId);
  return rule ? !rule.noExempt : true;
}

/* ---------- 扫描 ---------- */

/** 列出一个目录下的所有文本文件（相对路径）。 */
function listFiles(dir, base, acc) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return acc;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      listFiles(full, base, acc);
      continue;
    }
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (BINARY_EXT.has(ext)) continue;
    let st;
    try {
      st = fs.statSync(full);
    } catch (e) {
      continue;
    }
    if (st.size > MAX_FILE_BYTES) continue;
    acc.push({ full, rel: path.relative(base, full).split(path.sep).join("/") });
  }
  return acc;
}

/** 读一个文件；读不出 / 是二进制就跳过。 */
function readText(full) {
  let buf;
  try {
    buf = fs.readFileSync(full);
  } catch (e) {
    return null;
  }
  const probe = buf.slice(0, 4096);
  if (probe.includes(0)) return null; // 二进制
  return buf.toString("utf8");
}

/**
 * 扫一个面。
 * @returns {{files:Array, findings:Array, rulesEvaluated:Set<string>}}
 */
function scanFace(files, rules, faceName) {
  const findings = [];
  const rulesEvaluated = new Set();
  for (const f of files) {
    const text = readText(f.full);
    if (text === null) continue;
    for (const rule of rules) {
      rulesEvaluated.add(rule.id);
      const re = new RegExp(rule.re.source, rule.re.flags);
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        const line = text.slice(0, m.index).split("\n").length;
        if (rule.valueCheck && !rule.valueCheck(m[1] || "")) continue;
        findings.push({
          face: faceName,
          file: f.rel,
          line,
          rule: rule.id,
          label: rule.label,
          excerpt: m[0].slice(0, 60),
        });
      }
    }
  }
  return { findings, rulesEvaluated };
}

/* ---------- 主流程 ---------- */

const problems = [];
const notes = [];

/* 豁免清单（SC5） */
const allow = readAllowlist();
problems.push(...allow.problems.map((p) => `SC5 ${p}`));

/* 两个面 */
const siteFiles = fs.existsSync(SITE) ? listFiles(SITE, SITE, []) : [];
const rootFiles = listFiles(SCAN_ROOT, SCAN_ROOT, []).filter(
  (f) => !(fs.existsSync(SITE) && (f.full === SITE || f.full.startsWith(SITE + path.sep)))
);
const execFaceFiles = rootFiles.filter((f) => isExecFace(f.rel));

/* SC1 + SC2：两个面都扫 */
const strongAll = [...STRONG_RULES];
const rootStrong = scanFace(rootFiles, strongAll, "源码面");
const siteStrong = scanFace(siteFiles, strongAll, "产物面");

/* SC3：只扫「会被发布或执行」的部分 + 产物面 */
const rootGeneric = scanFace(execFaceFiles, GENERIC_RULES, "源码面（发布/执行面）");
const siteGeneric = scanFace(siteFiles, GENERIC_RULES, "产物面");

/* 豁免 */
const exemptKey = (e) => `${e.file}::${e.rule}`;
const exemptSet = new Set(allow.entries.map(exemptKey));
for (const e of allow.entries) {
  if (!ruleExemptable(e.rule)) {
    problems.push(
      `SC5 豁免「${e.file} · ${e.rule}」不允许 —— 这一类（私钥块）不许豁免。`
    );
  }
}
const allFindings = [
  ...rootStrong.findings,
  ...siteStrong.findings,
  ...rootGeneric.findings,
  ...siteGeneric.findings,
];
const kept = [];
for (const f of allFindings) {
  if (exemptSet.has(exemptKey({ file: f.file, rule: f.rule }))) {
    notes.push(`已豁免：${f.file} · ${f.rule}（${f.line} 行）`);
    continue;
  }
  kept.push(f);
}

for (const f of kept) {
  problems.push(
    `SC1/SC2/SC3 ${f.face} 发现疑似凭据：${f.file}:${f.line} · ${f.label}（规则 ${f.rule}）—— ${f.excerpt}`
  );
}

/* SC4：空跑防护 */
const rulesEvaluated = new Set([
  ...rootStrong.rulesEvaluated,
  ...siteStrong.rulesEvaluated,
  ...rootGeneric.rulesEvaluated,
  ...siteGeneric.rulesEvaluated,
]);
if (rootFiles.length === 0) {
  problems.push("SC4 源码面**一个文件都没扫到** —— 这一轮**没有关于凭据的任何结论**。");
}
if (rulesEvaluated.size < 5) {
  problems.push(
    `SC4 只评估到 ${rulesEvaluated.size} 条规则（低于下限 5）—— 规则表可能被改小了。`
  );
}
if (siteFiles.length === 0) {
  notes.push("产物面为空（没有 _site）⇒ 产物那一面这一轮**没有结论**。");
}

if (problems.length) {
  console.error("凭据不发布门禁未通过：\n");
  problems.forEach((p) => console.error(`  ✗ ${p}`));
  console.error("");
  console.error(
    "  ⇒ 改法：把凭据换成**运行时注入**（环境变量 / CI secret），" +
      "并**轮换**已经泄露的那一枚（删 git 历史不算补救 —— 凭据已经公开过）。"
  );
  console.error(
    "  ⇒ 确实不是凭据（测试夹具、样例密钥）时，写进 scripts/secrets-allowlist.json，" +
      "**必须写明理由**。"
  );
  console.error("");
  process.exit(1);
}

console.log(
  `凭据不发布门禁通过：源码面 ${rootFiles.length} 个文件、产物面 ${siteFiles.length} 个文件、` +
    `评估 ${rulesEvaluated.size} 条规则 ⇒ 未发现高置信度形态的凭据` +
    `（⚠️「未发现」**不等于**「没有凭据」：本门禁只抓高置信度形态，` +
    `低熵 / 自定义格式 / 分片拼接的凭据不在覆盖内；已推的提交由 GitHub 的 secret scanning 负责、` +
    `push 时由 push protection 拦，但**产物**与**未 push 的提交**是本门禁独占的那一段）。` +
    (notes.length ? ` ${notes.join("；")}` : "")
);
process.exit(0);
