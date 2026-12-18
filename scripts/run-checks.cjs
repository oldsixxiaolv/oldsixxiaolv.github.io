#!/usr/bin/env node
/**
 * MeteoHub · 统一生产门禁调度器
 *
 * 取代原 package.json 中 137 步串行 `npm run` 链：
 *   - 直接并发拉起核心静态门禁（默认并发 6），消除 136 次 npm CLI 嵌套开销；
 *   - 浏览器溢出检测（check-overflow.cjs）可通过 `--no-browser` 跳过（供 build:fast）。
 *
 * 用法：
 *   node scripts/run-checks.cjs              # 全量生产门禁（含移动端溢出检测）
 *   node scripts/run-checks.cjs --no-browser # 快速静态门禁（< 5s）
 */
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const NO_BROWSER = process.argv.includes("--no-browser");
const CONCURRENCY = Math.max(1, Number(process.env.CHECK_CONCURRENCY) || 6);

const STATIC_GATES = [
  // 核心站点与产物完整性
  "verify-site.cjs",
  "check-artifact-hygiene.cjs",
  "check-404-depth.cjs",
  "check-navigation-contract.cjs",
  "check-feed-discovery.cjs",
  "check-feed-title.cjs",
  "check-home-chart.cjs",
  "check-related-links.cjs",
  "check-about-dataset.cjs",
  "check-identity-handles.cjs",
  // 学术引用与结构化数据
  "check-jsonld.cjs",
  "check-citation-meta.cjs",
  "check-citation-authority.cjs",
  "check-citation-cff.cjs",
  "check-doi-links.cjs",
  "check-copy-export.cjs",
  // 内容与草稿/语言防线
  "check-blog-frontmatter.cjs",
  "check-draft-leak.cjs",
  "check-tag-leak.cjs",
  "check-lang.cjs",
  "check-site-language.cjs",
  // CSS / JS / 图片 / 交互
  "check-css-braces.cjs",
  "check-dead-css.cjs",
  "check-wrapping.cjs",
  "check-site-js.cjs",
  "check-js-targets.cjs",
  "check-paper-interaction.cjs",
  "check-image-assets.cjs",
  "check-img-srcset.cjs",
  "check-img-loading.cjs",
  "check-author-assets.cjs",
  "check-figure-cover.cjs",
  // 无障碍与打印/动效
  "check-a11y.cjs",
  "check-focus-ring.cjs",
  "check-print-theme.cjs",
  "check-reduced-motion.cjs",
  // 安全、依赖与部署工作流
  "check-secrets.cjs",
  "check-url-safety.cjs",
  "check-security-headers.cjs",
  "check-target-blank-rel.cjs",
  "check-third-party.cjs",
  "check-deps.cjs",
  "check-deploy-target.cjs",
];

const BROWSER_GATES = ["check-overflow.cjs"];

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

async function runPool(files, concurrency) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < files.length) {
      const file = files[idx++];
      results.push(await runOne(file));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  return results;
}

(async () => {
  const t0 = Date.now();
  const staticRes = await runPool(STATIC_GATES, CONCURRENCY);
  const browserRes = NO_BROWSER ? [] : await runPool(BROWSER_GATES, 1);
  const all = [...staticRes, ...browserRes];
  const failed = all.filter((r) => r.code !== 0);
  const totalSec = ((Date.now() - t0) / 1000).toFixed(2);

  if (failed.length) {
    console.error(`\n❌ 门禁检查未通过（${failed.length}/${all.length} 项失败，耗时 ${totalSec}s）：\n`);
    for (const f of failed) {
      console.error(`--- ✗ ${f.file} (exit ${f.code}, ${f.ms}ms) ---`);
      if (f.err.trim()) console.error(f.err.trim());
      else if (f.out.trim()) console.error(f.out.trim());
      console.error("");
    }
    process.exit(1);
  }

  console.log(
    `✓ 全部 ${all.length} 项生产门禁通过（${totalSec}s` +
      (NO_BROWSER ? "，已跳过浏览器溢出检测 --no-browser" : "，含浏览器多档溢出检测") +
      "）"
  );
})();
