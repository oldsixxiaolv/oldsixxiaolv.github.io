#!/usr/bin/env node
/**
 * MeteoHub · 按需运行核心门禁自测（`npm test`）
 *
 * 自测已从 `npm run build` 移出，仅在修改门禁或需要深度回归时按需运行。
 * 支持按关键字过滤：例如 `npm test -- jsonld` 或 `npm test -- citation`。
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const filters = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const CONCURRENCY = Math.max(1, Number(process.env.TEST_CONCURRENCY) || 4);

const files = fs
  .readdirSync(__dirname)
  .filter((f) => /^test-.*\.cjs$/.test(f))
  .filter((f) => !filters.length || filters.some((kw) => f.includes(kw)))
  .sort();

if (!files.length) {
  console.error(`未匹配到任何自测脚本（过滤词：${filters.join(", ") || "无"}）`);
  process.exit(1);
}

function runOne(file) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, file)], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      resolve({ file, code: code ?? 1, ms: Date.now() - start, out, err });
    });
  });
}

(async () => {
  const t0 = Date.now();
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < files.length) {
      const file = files[idx++];
      const r = await runOne(file);
      results.push(r);
      const mark = r.code === 0 ? "✓" : "✗";
      console.log(`  ${mark} ${r.file} (${(r.ms / 1000).toFixed(2)}s)`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));

  const failed = results.filter((r) => r.code !== 0);
  const totalSec = ((Date.now() - t0) / 1000).toFixed(2);
  if (failed.length) {
    console.error(`\n❌ ${failed.length}/${results.length} 个自测失败（${totalSec}s）：\n`);
    for (const f of failed) {
      console.error(`--- ✗ ${f.file} (exit ${f.code}) ---`);
      if (f.err.trim()) console.error(f.err.trim());
      else if (f.out.trim()) console.error(f.out.trim());
    }
    process.exit(1);
  }
  console.log(`\n✓ 全部 ${results.length} 个门禁自测通过（${totalSec}s）`);
})();
