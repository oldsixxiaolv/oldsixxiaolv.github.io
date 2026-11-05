/**
 * 相对 require 的**闭包** —— 「把一个模块搬进沙箱时，它依赖的那些文件也得一起搬」。
 *
 * 为什么要有这个文件（2026-11-05 场次，D131 建议①与建议②）：
 *   D131（2026-10-29）那次把 `src/_data/site.js` 改成 `require("../eleventy-draft.cjs")`
 *   ⇒ **六个沙箱同时判红**（每个都报「Cannot find module '../eleventy-draft.cjs'」）。
 *   根因不是「依赖变了」，而是：**site.js 被手工复制进沙箱，而它的同层依赖是
 *   靠每个沙箱各自手写一份清单带进去的** ⇒ 全仓有 5 处这样的手工清单。
 *   ⇒ **下一个**依赖加进来，这 5 处会**再红一次**，而且红因是同一个
 *   （"module not found"），**看不出是谁的债**。
 *
 * 这份文件把那份清单**收口成一处**：
 *   · `closureOf(entry)` —— 自动算出 entry 的**相对 require 传递闭包**；
 *   · `copyClosureInto(dest, entries)` —— 按**仓内相对层级**把 entry ＋ 闭包复制进沙箱。
 *
 * ⚠️ **为什么「按仓内相对层级复制」是对的**（这是 Node 的模块解析规则，不是经验之谈）：
 *   Node 解析**相对** specifier 时，基准是**要求它的那个文件自己的目录**（`__dirname`），
 *   不是 cwd、也不是任何全局根 ⇒ 把 `src/_data/site.js` 搬到沙箱的 `src/_data/` 下之后，
 *   它那句 `require("../../scripts/lib/identity.cjs")` 仍然要落到
 *   `<沙箱>/scripts/lib/identity.cjs` ⇒ **闭包必须按同一套相对层级摆放**，
 *   否则哪怕文件都在，require 照样解析不到。
 *   （而 `require("fs")` / `require("gray-matter")` 这类**裸** specifier 走
 *   `module.paths` 的 node_modules 查找 ⇒ 沙箱用软链带一份 node_modules 即可，不属闭包。）
 *
 * ⚠️ **本文件只跟相对 require**：
 *   裸 specifier（第三方包）**不进闭包** —— 沙箱靠 node_modules 软链提供它们
 *   （见各沙箱里的 `fs.symlinkSync(..., "node_modules", "dir")`），
 *   把它们算进闭包会把几百 MB 复制进每个临时目录。
 *
 * ⚠️ **诚实边界**：
 *   · 闭包是按**源码文本里的 require 字面量**算的 ⇒ 动态 require
 *     （`require(name)` 变量形式）算不出来 ⇒ 那类写法**必须另行处理**，
 *     本文件**不猜**（算不到就是算不到，调用方会看到 `dynamicRequires` 里的条目）。
 *   · 本文件**不做**「文件该复制到哪」的业务判断 —— 它只保证
 *     「相对依赖在**同一套相对层级**下齐备」。
 */

const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..", "..");

/**
 * 取源码里所有**相对** require 的 specifier。
 * @param {string} src 源码文本
 * @returns {{relative: string[], dynamic: string[]}} relative＝静态的相对 specifier；
 *   dynamic＝变量形式的 require（`require(x)`）—— 闭包算不到，**如实报出来**而不是假装没有。
 */
function scanRequires(src) {
  const relative = [];
  const dynamic = [];
  // 静态：require("./x") / require('../y')
  const reStatic = /\brequire\(\s*(["'])(\.[^"']*)\1\s*\)/g;
  let m;
  while ((m = reStatic.exec(src))) relative.push(m[2]);
  // 动态：require(名字) —— 排除上面的静态形态，也排除 require.resolve / require.cache
  const reDynamic = /\brequire\(\s*([A-Za-z_$][\w$]*)\s*\)/g;
  while ((m = reDynamic.exec(src))) dynamic.push(m[1]);
  return { relative, dynamic };
}

/**
 * 算出 entry 的**相对 require 传递闭包**（含 entry 本身），路径一律是**仓内相对路径**。
 * @param {string} entryRel 入口文件的仓内相对路径（如 "src/_data/site.js"）
 * @param {{repoRoot?: string}} [opts]
 * @returns {{files: string[], missing: string[], dynamic: string[]}}
 *   files＝闭包（含 entry），已排序；missing＝源码里 require 了但**磁盘上不存在**的相对目标
 *   （⇒ 源码本身坏了，必须响亮地报出来，不许静默跳过）；
 *   dynamic＝变量形式的 require（闭包算不到，如实列出）。
 */
function closureOf(entryRel, opts = {}) {
  const repoRoot = opts.repoRoot || REPO_ROOT;
  const files = new Set();
  const missing = new Set();
  const dynamic = new Set();
  const queue = [path.normalize(entryRel)];
  while (queue.length) {
    const rel = queue.shift();
    if (files.has(rel)) continue;
    files.add(rel);
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) {
      missing.add(rel);
      continue;
    }
    const { relative: rels, dynamic: dyn } = scanRequires(fs.readFileSync(abs, "utf8"));
    dyn.forEach((d) => dynamic.add(`${rel} → require(${d})`));
    for (const spec of rels) {
      const target = path.normalize(path.join(path.dirname(rel), spec));
      if (!files.has(target)) queue.push(target);
    }
  }
  return {
    files: [...files].sort(),
    missing: [...missing].sort(),
    dynamic: [...dynamic].sort(),
  };
}

/**
 * 把 entry ＋ 它的闭包复制进 `destRoot`，**按仓内相对层级**摆放。
 * @param {string} destRoot 沙箱根目录
 * @param {string[]} entryRels 入口文件的仓内相对路径（可多个）
 * @param {{repoRoot?: string}} [opts]
 * @returns {{copied: string[], closure: string[]}} copied＝实际写下去的文件；closure＝闭包成员
 * @throws 源码里 require 了磁盘上不存在的相对目标 ⇒ 直接抛错（不许静默降级成「少带一个」）
 */
function copyClosureInto(destRoot, entryRels, opts = {}) {
  const repoRoot = opts.repoRoot || REPO_ROOT;
  const closure = new Set();
  const missing = [];
  for (const entry of entryRels) {
    const r = closureOf(entry, { repoRoot });
    r.files.forEach((f) => closure.add(f));
    r.missing.forEach((f) => missing.push(f));
  }
  if (missing.length) {
    throw new Error(
      `site-closure：源码里的相对 require 指向磁盘上不存在的文件 —— ` +
        `${missing.join(" / ")}（这是**源码本身坏了**，不是闭包算不出来）`
    );
  }
  const copied = [];
  for (const rel of [...closure].sort()) {
    const dst = path.join(destRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, rel), dst);
    copied.push(rel);
  }
  return { copied, closure: [...closure].sort() };
}

module.exports = {
  REPO_ROOT,
  scanRequires,
  closureOf,
  copyClosureInto,
};
