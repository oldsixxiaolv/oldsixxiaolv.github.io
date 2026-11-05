#!/usr/bin/env node
/**
 * 沙箱依赖闭包门禁 —— 守住「把模块搬进沙箱时，它的相对依赖也一起搬」这件事（判据 SB1–SB4）。
 *
 * 为什么要有这道门禁（2026-11-05 场次，落地 D131 留下的建议①与建议②）：
 *   D131（2026-10-29）那次把 `src/_data/site.js` 改成 `require("../eleventy-draft.cjs")`
 *   ⇒ **六个沙箱同时判红**，每个都报一句「Cannot find module '../eleventy-draft.cjs'」。
 *   根因不是「依赖变了」，而是：**site.js 是被手工复制进沙箱的，而它的同层依赖
 *   靠每个沙箱各自手写一份清单带进去** ⇒ 全仓有 **5 处**这样的手工清单
 *   （test-draft-leak / test-feed-discovery / test-feed-title / test-figure-cover /
 *   test-image-assets），今天 5 处**都**写着「⚠️ 同层依赖也要带齐（D131）」。
 *   ⇒ **下一个**依赖加进来，这 5 处会**再红一次**，而且红因是同一句 module not found
 *   ⇒ 看不出是谁的债 ⇒ 处置成本是「逐个排查 + 逐个补清单」。
 *
 *   假红的代价不是多报一次，而是**训练人忽略 CI**（外部研究也是这个结论：
 *   持续出现的 flaky 会把人推向「再跑一遍」，而不是去查根因 ⇒ CI 不再是可信信号）。
 *   ⇒ 这道门禁 + `scripts/lib/site-closure.cjs` 共享工具，把那份清单**收口成一处**：
 *     闭包由工具自动算（跟着 site.js 的源码走），下一个依赖加进来**不必再改任何沙箱**。
 *
 * 四条判据（编号用独立字母体系 SB*，与既有各族均不同名）：
 *   SB1 **真源 site.js 的副本一律不许手工维护** ——
 *        扫全仓 `scripts/test-*.cjs`，找「把**仓内真实的** `src/_data/site.js`
 *        复制/写进沙箱」的调用点 ⇒ 必须为 **0**（改用共享工具）。
 *        ⚠️ **区分「真源」与「替身」**：夹具里大量出现**合成**的 site.js
 *        （`const SITE_SRC = [...]` 这种数组/模板字面量），它们**不 require 任何东西**
 *        ⇒ 不属闭包范围 ⇒ **不许判它们**（判了就是假红）。
 *   SB2 **共享工具算出的闭包必须与一份独立实现一致** ——
 *        门禁**自己**再算一遍闭包，用的是**另一套路径解析**（Node 自己的解析器
 *        `createRequire().resolve()`，而工具是自己按 dirname 拼）⇒ 两套独立实现必须给出同一个集合。
 *   SB3 **共享工具复制出来的副本必须真能被 require** ——
 *        真跑一次：把 site.js 复制进临时目录再 `require()` 它 ⇒ 缺一个同层依赖就抛错 ⇒ 判红。
 *        这是**行为判据**（不依赖任何文本形状）⇒ 零假红。
 *   SB4 **覆盖度自证** ——
 *        门禁扫到的 `scripts/test-*.cjs` 数量必须等于磁盘上的实数（扫描面不许被收窄），
 *        且**至少有 1 处**在用共享工具（否则说明收口是空的，工具形同虚设）。
 *
 * ⚠️ **诚实边界**：
 *   · SB1 是**文本形状**判据（弱）：它认的是「写文件调用 + 源表达式里出现 site.js 字面量」。
 *     刻意写得**窄**：宁可漏过一个古怪写法，也不许把合成替身判红 —— 假红会毁掉这道门禁的可信度。
 *     真正兜底的是 **SB3**（行为）：只要沙箱真的加载 site.js，缺依赖一定会炸。
 *   · 本门禁只管 `site.js` 这条入口。**别的模块**（数据文件等）也是同一机制，
 *     但它们的闭包由各自沙箱按需复制；本门禁不越界去管（**一条事实一份判据**）。
 *   · 本门禁**不判断**「闭包该有多大」—— 闭包是算出来的，不是人定的。
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createRequire } = require("module");
const { closureOf, copyClosureInto } = require("./lib/site-closure.cjs");

const ROOT = path.resolve(__dirname, "..");
const SCRIPTS_DIR = path.join(ROOT, "scripts");
const SITE_JS_REL = "src/_data/site.js";

/* 判据开关：自测的「判据级负对照」靠把它们关掉来证明「破坏没打上会被发现」。 */
const SB1_ON = true;
const SB2_ON = true;
const SB3_ON = true;
const SB4_ON = true;

const problems = [];
const fail = (id, msg) => problems.push({ id, msg });

/* ================= 扫描面 ================= */

const testFiles = fs
  .readdirSync(SCRIPTS_DIR)
  .filter((f) => /^test-.*\.cjs$/.test(f))
  .sort();

/* ================= 工具函数：把源码变成「只有代码」 ================= */

/**
 * 词法分析：把源码变成**只有代码**的版本 ——
 *   注释被抹成空格；字符串字面量与正则字面量被换成占位符 `__STRn__`（内容记在 litMap 里）。
 *
 * ⚠️ **为什么必须做这一步**（这是本轮自测当场抓出来的真问题）：
 *   门禁要认的是「**代码里**真的调用了写文件函数，把仓内真实的 site.js 写进沙箱」。
 *   而「一段写在字符串里的示例代码」与「一段写在注释里的说明」**都不是调用** ——
 *   本仓的**自测脚本里就写着这类注入片段**（它得把一个坏例子拼出来打进副本）
 *   ⇒ 不做词法分析 ⇒ **门禁把自测自己判红** ⇒ 每一档的红因都被污染 ⇒
 *   这道门禁当场失去可信度（**假红比漏报更贵**：它训练人忽略 CI）。
 *
 * @param {string} src 源码
 * @returns {{code: string, litMap: Map<string,string>}}
 */
function codeOnly(src) {
  const litMap = new Map();
  const REGEX_PREV = new Set([
    "=", "(", ",", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^",
  ]);
  let out = "";
  let i = 0;
  let prev = "";
  const n = src.length;
  while (i < n) {
    const c = src[i];
    // 行注释
    if (c === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    // 块注释
    if (c === "/" && src[i + 1] === "*") {
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        out += src[i] === "\n" ? "\n" : " ";
        i++;
      }
      out += "  ";
      i += 2;
      continue;
    }
    // 正则字面量（靠「前一个有效字符」判断这个 / 是除号还是正则开头）
    if (c === "/" && (prev === "" || REGEX_PREV.has(prev))) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n) {
        const d = src[j];
        if (d === "\\") {
          j += 2;
          continue;
        }
        if (d === "\n") break;
        if (d === "[") inClass = true;
        else if (d === "]") inClass = false;
        else if (d === "/" && !inClass) {
          closed = true;
          break;
        }
        j++;
      }
      if (closed) {
        const key = `__STR${litMap.size}__`;
        litMap.set(key, src.slice(i, j + 1));
        out += key;
        i = j + 1;
        while (i < n && /[a-z]/i.test(src[i])) {
          out += src[i];
          i++;
        }
        prev = "x";
        continue;
      }
    }
    // 字符串字面量（' " `）
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      let j = i + 1;
      let content = "";
      while (j < n) {
        if (src[j] === "\\") {
          content += src[j + 1] ?? "";
          j += 2;
          continue;
        }
        if (src[j] === quote) break;
        content += src[j];
        j++;
      }
      const key = `__STR${litMap.size}__`;
      litMap.set(key, content);
      out += key;
      i = j + 1;
      prev = "x";
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    out += c;
    i++;
  }
  return { code: out, litMap };
}

/** 取 `(` 之后的实参文本，直到配对的 `)`；模板字面量里的括号不算。 */
function argsTextOf(src, openIdx) {
  let depth = 0;
  let quote = null;
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return src.slice(openIdx + 1, i);
    }
  }
  return null;
}

/** 按**顶层**逗号切分实参（嵌套的括号/字符串里的逗号不算）。 */
function splitArgs(argText) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (let i = 0; i < argText.length; i++) {
    const c = argText[i];
    if (quote) {
      cur += c;
      if (c === "\\") {
        cur += argText[++i] ?? "";
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      cur += c;
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

/** 取一个文件里所有 `const/let/var` 的名字 → 定义文本（一行内的）。 */
function aliasDefs(src) {
  const m = {};
  for (const x of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]{0,400})/g)) {
    m[x[1]] = x[2];
  }
  return m;
}

/**
 * 这个表达式（或它指向的那个 const）**是不是在讲 site.js**。
 * - 表达式里直接出现 site.js 字面量 ⇒ 是；
 * - 表达式是个裸标识符 ⇒ 查它的 const 定义（**只查一层**）⇒ 定义的字面量里有 site.js ⇒ 是；
 * - 定义的字面量里没有 site.js ⇒ 那是**合成内容**（夹具里的替身 site.js）⇒ 不是。
 */
function mentionsSiteJs(expr, litMap, aliases, depth = 0) {
  for (const m of expr.matchAll(/__STR(\d+)__/g)) {
    const content = litMap.get(`__STR${m[1]}__`);
    if (content && content.includes("site.js")) return true;
  }
  if (depth > 1) return false;
  const id = expr.trim().match(/^[A-Za-z_$][\w$]*$/);
  // ⚠️ 这个正则**没有捕获组** ⇒ 标识符本身是 id[0]（不是 id[1]）——
  //   写成 id[1] ⇒ aliases[undefined] ⇒ 递归从未发生 ⇒ 整条判据静默失效。
  if (id && aliases[id[0]] !== undefined) {
    return mentionsSiteJs(aliases[id[0]], litMap, aliases, depth + 1);
  }
  return false;
}

/**
 * 这个文件**真的** require 了共享工具吗？
 * ⚠️ 必须看**代码**里 require 的实参内容：codeOnly 之后字符串已被换成占位符，
 *   按字面量匹配会一个都匹配不到；而**写在字符串里的**那句 require（自测的注入片段）
 *   又**不算**真的在用 ⇒ 只能按「require 调用的实参占位符内容」判。
 */
function requiresClosureTool(code, litMap) {
  for (const m of code.matchAll(/\brequire\s*\(/g)) {
    const argText = argsTextOf(code, m.index + m[0].length - 1);
    if (argText === null) continue;
    for (const mm of argText.matchAll(/__STR(\d+)__/g)) {
      const content = litMap.get(`__STR${mm[1]}__`);
      if (content && content.includes("site-closure.cjs")) return true;
    }
  }
  return false;
}

const WRITE_CALLS = [
  /\bcopyFileSync\s*\(/g,
  /\bcopyFile\s*\(/g,
  /\bwriteFileSync\s*\(/g,
  /\bwriteFile\s*\(/g,
  /\bwrite\s*\(/g,
];

/**
 * 找出「把**仓内真实的** site.js 写进沙箱」的调用点。
 * @returns {{file: string, line: number, call: string, src: string}[]}
 */
function handRolledSiteCopies() {
  const hits = [];
  for (const file of testFiles) {
    const raw = fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8");
    const { code, litMap } = codeOnly(raw);
    const aliases = aliasDefs(code);
    for (const re of WRITE_CALLS) {
      for (const m of code.matchAll(re)) {
        const openIdx = m.index + m[0].length - 1;
        const argText = argsTextOf(code, openIdx);
        if (argText === null) continue;
        const parts = splitArgs(argText);
        const isCopy = /copyFile/.test(m[0]);
        const dstExpr = (isCopy ? parts[1] : parts[0]) || "";
        const srcExpr = (isCopy ? parts[0] : parts[1]) || "";
        // 落点必须像 site.js
        if (!mentionsSiteJs(dstExpr, litMap, aliases)) continue;
        // 来源必须像「仓内真实文件」；合成内容（替身）不算
        if (!mentionsSiteJs(srcExpr, litMap, aliases)) continue;
        hits.push({
          file,
          line: raw.slice(0, m.index).split("\n").length,
          call: m[0].trim(),
          src: srcExpr.trim().replace(/\s+/g, " ").slice(0, 90),
        });
      }
    }
  }
  return hits;
}

/* ================= 判据 SB1：真源副本一律不许手工维护 ================= */

if (SB1_ON) {
  const hits = handRolledSiteCopies();
  if (hits.length) {
    fail(
      "SB1",
      `有 ${hits.length} 处**手工**维护「仓内真实 site.js 的副本」，必须改用共享工具 ` +
        `scripts/lib/site-closure.cjs（copyClosureInto）—— ` +
        hits.map((h) => `${h.file}:${h.line}（${h.call} ← ${h.src}）`).join("；") +
        `。理由：手工清单漏一个同层依赖 ⇒ 沙箱加载 site.js 即抛错 ⇒ ` +
        `D131 那次六个沙箱同时红就是这么来的；下一个依赖加进来还会再红一次。`
    );
  }
}

/* ================= 判据 SB2：两套独立实现必须给出同一个闭包 ================= */

/** 集合相等（**不看顺序** —— 顺序不是事实，集合才是）。 */
function sameSet(a, b) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((x, i) => x === sb[i]);
}

/**
 * 门禁**自己**的第二套闭包实现 —— 刻意与工具**不同**：
 *   工具：自己按 `dirname` 拼路径；
 *   这里：用 **Node 自己的模块解析器**（`createRequire(file).resolve(spec)`）。
 * 两套实现给出同一个集合 ⇒ 闭包算对了；不一致 ⇒ 有一边错了 ⇒ 判红。
 */
function nodeResolvedClosure(entryRel) {
  const seen = new Set();
  const queue = [path.normalize(entryRel)];
  while (queue.length) {
    const rel = path.normalize(queue.shift());
    if (seen.has(rel)) continue;
    seen.add(rel);
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const src = fs.readFileSync(abs, "utf8");
    const specs = [...src.matchAll(/require\s*\(\s*(['"])(\.[^'"]*)\1\s*\)/g)].map((m) => m[2]);
    const req = createRequire(abs);
    for (const spec of specs) {
      let resolved;
      try {
        resolved = req.resolve(spec);
      } catch {
        continue;
      }
      const target = path.relative(ROOT, resolved);
      if (!seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

if (SB2_ON) {
  const tool = closureOf(SITE_JS_REL, { repoRoot: ROOT });
  const independent = nodeResolvedClosure(SITE_JS_REL);
  if (!tool.files.length) {
    fail("SB2", `共享工具算出的闭包是**空的** —— ${SITE_JS_REL} 的相对依赖没被算进来（闭包算法坏了）。`);
  } else if (tool.missing.length) {
    fail(
      "SB2",
      `共享工具算闭包时发现源码里 require 了**磁盘上不存在**的文件：` +
        `${tool.missing.join(" / ")} ⇒ 这是**源码本身坏了**，不是闭包算不出来。`
    );
  } else if (!sameSet(tool.files, independent)) {
    fail(
      "SB2",
      `两套独立实现算出的闭包不一致 —— 共享工具：{${tool.files.join(" / ")}}；` +
        `门禁用 Node 自己的解析器算：{${independent.join(" / ")}}。` +
        `闭包必须与「谁在 require 谁」的事实一致，否则沙箱照样会缺依赖。`
    );
  }
}

/* ================= 判据 SB3：副本必须真能被 require（行为判据） ================= */

if (SB3_ON) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-sb-closure-"));
  try {
    copyClosureInto(tmp, [SITE_JS_REL], { repoRoot: ROOT });
    const copyPath = path.join(tmp, SITE_JS_REL);
    if (!fs.existsSync(copyPath)) {
      fail("SB3", `共享工具复制完，沙箱里仍然没有 ${SITE_JS_REL}。`);
    } else {
      // 真跑：缺一个同层依赖就会在这里抛错 ⇒ 判红（行为判据，不依赖任何文本形状）。
      const mod = require(copyPath);
      if (!mod || typeof mod !== "object") {
        fail("SB3", `共享工具复制出来的 site.js 副本加载后不是对象 —— 副本不完整。`);
      }
    }
  } catch (e) {
    fail(
      "SB3",
      `共享工具复制出来的 site.js 副本 **require 失败**：${e.message} —— ` +
        `⇒ 工具算出的闭包不完整（或按仓内相对层级摆放的规则被破坏）。`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/* ================= 判据 SB4：覆盖度自证 ================= */

if (SB4_ON) {
  const onDisk = fs
    .readdirSync(SCRIPTS_DIR)
    .filter((f) => /^test-.*\.cjs$/.test(f));
  if (testFiles.length !== onDisk.length) {
    fail(
      "SB4",
      `扫描面与磁盘不一致：扫到 ${testFiles.length} 个 test-*.cjs，磁盘上有 ${onDisk.length} 个 —— ` +
        `扫描面被收窄会让「手工副本」那条判据恒绿。`
    );
  }
  const users = testFiles.filter((f) => {
    const { code, litMap } = codeOnly(fs.readFileSync(path.join(SCRIPTS_DIR, f), "utf8"));
    return requiresClosureTool(code, litMap);
  });
  if (!users.length) {
    fail(
      "SB4",
      `没有任何沙箱在用共享工具 scripts/lib/site-closure.cjs ⇒ 收口是空的，` +
        `共享工具形同虚设（门禁自己却绿着）。`
    );
  }
}

/* ================= 汇总 ================= */

if (problems.length) {
  console.error("沙箱依赖闭包门禁未通过：\n");
  problems.forEach((p) => console.error(`  · ${p.id}：${p.msg}`));
  console.error("");
  process.exit(1);
}

const closure = closureOf(SITE_JS_REL, { repoRoot: ROOT });
const users = testFiles.filter((f) => {
  const { code, litMap } = codeOnly(fs.readFileSync(path.join(SCRIPTS_DIR, f), "utf8"));
  return requiresClosureTool(code, litMap);
});
console.log(
  `沙箱依赖闭包门禁通过：${SITE_JS_REL} 的相对 require 闭包 = ` +
    `{${closure.files.join(" / ")}}（两套独立实现一致，且副本真能被 require）；` +
    `全仓 ${testFiles.length} 个 test-*.cjs 里**零**手工真源副本，` +
    `收口到共享工具的有 ${users.length} 个（${users.join(" / ")}）。`
);
