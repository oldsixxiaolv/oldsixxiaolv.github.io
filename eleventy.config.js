/* ============================================================================
 * MeteoHub · Eleventy (v3) Configuration
 *   - Input:  src/
 *   - Output: _site/ (production) | _site_dev/ (--serve) | --output override
 *   - Domain modules: src/_lib/{filters,citations,jsonld}.cjs
 * ========================================================================== */

const fs = require("fs");
const path = require("path");
const MarkdownIt = require("markdown-it");
const { minifyProductAssets } = require("./scripts/lib/css-comments.cjs");
const { doiLinkPlugin } = require("./scripts/lib/doi-links.cjs");
const { isDraftDir } = require("./src/eleventy-draft.cjs");
const { registerCoreFilters } = require("./src/_lib/filters.cjs");
const { registerCitationFilters } = require("./src/_lib/citations.cjs");
const { registerJsonLdFilters } = require("./src/_lib/jsonld.cjs");

const IS_SERVE_MODE = process.argv.includes("--serve");

function outputFromArgv(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--output=")) return a.slice("--output=".length);
    if (a === "--output" && argv[i + 1] && !argv[i + 1].startsWith("-")) return argv[i + 1];
  }
  return null;
}

const OUT_DIR = outputFromArgv(process.argv) || (IS_SERVE_MODE ? "_site_dev" : "_site");
const OUT_ABS = path.resolve(__dirname, OUT_DIR);

// Remove macOS AppleDouble (._*) sidecars on exFAT drives
function stripMacResourceForks(rootDir) {
  const stack = [rootDir];
  while (stack.length) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const ent of entries) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push(p);
      else if (ent.name.startsWith("._")) {
        try {
          fs.unlinkSync(p);
        } catch (_) {}
      }
    }
  }
}

function cleanOutputDir(dirName) {
  const dir = path.resolve(__dirname, dirName);
  const rel = path.relative(dir, __dirname);
  const isRepoOrAncestor = rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  const isSrc =
    dir === path.join(__dirname, "src") ||
    dir.startsWith(path.join(__dirname, "src") + path.sep);
  if (isRepoOrAncestor || isSrc) {
    throw new Error(`[eleventy.config] 拒绝把 ${dir} 当作输出目录清空`);
  }
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
  }
}

stripMacResourceForks(path.join(__dirname, "src"));
cleanOutputDir(OUT_DIR);

module.exports = function (eleventyConfig) {
  const isDevServer =
    process.argv.includes("--serve") && process.env.NODE_ENV !== "production";
  const isProductionBuild = !isDevServer;

  eleventyConfig.setDataDeepMerge(true);

  /* ---------- 1. Passthrough copy ---------- */
  const assetGlobs = [
    "src/assets/css/pages.css",
    "src/assets/css/paper.css",
    "src/assets/css/about.css",
    "src/assets/css/print.css",
    "src/assets/js/*.js",
    "src/assets/js/paper-reader/*.js",
    "src/assets/fonts/**/*.{woff,woff2,ttf,otf,eot}",
    "src/assets/*.svg",
    "src/assets/img/**/*.{png,jpg,jpeg,webp}",
  ];
  for (const glob of assetGlobs) {
    eleventyConfig.addPassthroughCopy(glob);
  }
  eleventyConfig.addPassthroughCopy("src/favicon.ico");

  // Copy non-draft paper annotations.json into _site/content/papers/<slug>/
  const copyAnnotations = () => {
    const papersRoot = path.join(__dirname, "src/content/papers");
    if (!fs.existsSync(papersRoot)) return;
    for (const slug of fs.readdirSync(papersRoot)) {
      const contentDir = path.join(papersRoot, slug);
      let st = null;
      try {
        st = fs.statSync(contentDir);
      } catch (_) {
        continue;
      }
      if (!st.isDirectory() || isDraftDir(contentDir)) continue;
      const src = path.join(contentDir, "annotations.json");
      if (!fs.existsSync(src)) continue;
      const dest = path.join(OUT_ABS, "content/papers", slug, "annotations.json");
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  };

  // Copy non-draft cover.{svg,png,jpg,jpeg,webp} alongside rendered index.html
  const copyCovers = () => {
    for (const section of ["papers", "blog", "portfolio"]) {
      const srcRoot = path.join(__dirname, "src/content", section);
      const destRoot = path.join(OUT_ABS, section);
      if (!fs.existsSync(srcRoot)) continue;
      for (const slug of fs.readdirSync(srcRoot)) {
        const contentDir = path.join(srcRoot, slug);
        if (!fs.statSync(contentDir).isDirectory() || isDraftDir(contentDir)) continue;
        for (const ext of ["svg", "png", "jpg", "jpeg", "webp"]) {
          const src = path.join(contentDir, `cover.${ext}`);
          const dest = path.join(destRoot, slug, `cover.${ext}`);
          if (fs.existsSync(src)) {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(src, dest);
          }
        }
      }
    }
  };

  /* ---------- 2. Post-build hook: core site.css bundle + assets + minify ---------- */
  eleventyConfig.on("eleventy.after", () => {
    const cssDir = path.join(__dirname, "src/assets/css");
    const coreParts = [
      "tokens.css",
      "base.css",
      "components/_nav.css",
      "components/_button.css",
      "components/_badge.css",
      "components/_list.css",
      "components/_misc.css",
      "layout.css",
      "a11y.css",
    ];
    const siteCssOut = path.join(OUT_ABS, "assets/css/site.css");
    const body = coreParts
      .map((rel) => fs.readFileSync(path.join(cssDir, rel), "utf8").trim())
      .join("\n\n") + "\n";

    fs.mkdirSync(path.dirname(siteCssOut), { recursive: true });
    fs.writeFileSync(siteCssOut, body, "utf8");

    copyCovers();
    copyAnnotations();
    minifyProductAssets(OUT_ABS);
    // Must run last so AppleDouble files created during writes are cleaned
    stripMacResourceForks(OUT_ABS);
  });

  eleventyConfig.setServerOptions({ port: 8080, showAllErrors: true });

  /* ---------- 3. Filters & shortcodes ---------- */
  registerCoreFilters(eleventyConfig);
  registerCitationFilters(eleventyConfig);
  registerJsonLdFilters(eleventyConfig);

  const md = new MarkdownIt({ html: true, linkify: true, typographer: true }).use(doiLinkPlugin);
  eleventyConfig.addFilter("md", (value) => (value ? md.render(String(value)) : ""));
  eleventyConfig.amendLibrary("md", (mdLib) => {
    mdLib.use(doiLinkPlugin);
  });

  eleventyConfig.addShortcode("inlineCss", function (filename) {
    const filePath = path.join(__dirname, filename);
    try {
      return `<style>${fs.readFileSync(filePath, "utf8")}</style>`;
    } catch (e) {
      console.warn(`[inlineCss] cannot read ${filename}: ${e.message}`);
      return `<!-- inlineCss: missing ${filename} -->`;
    }
  });

  /* ---------- 4. Global data ---------- */
  eleventyConfig.addGlobalData("buildYear", () => new Date().getFullYear());

  const ABOUT_PATH = path.join(__dirname, "src", "content", "about.md");
  const SITE_DATA = require(path.join(__dirname, "src", "_data", "site.js"));
  const ABOUT_PLACEHOLDERS = {
    DATASET_URL: SITE_DATA.publications[0].software.url,
    DATASET_DOI: SITE_DATA.publications[0].software.doi,
  };
  const fillAboutPlaceholders = (text) =>
    Object.entries(ABOUT_PLACEHOLDERS).reduce(
      (acc, [key, value]) => acc.split(`{{${key}}}`).join(value || `{{${key}}}`),
      text
    );
  eleventyConfig.addGlobalData("aboutHtml", () => {
    try {
      const raw = fs.readFileSync(ABOUT_PATH, "utf8");
      const parts = raw.split("---");
      const body = parts.length >= 3 ? parts.slice(2).join("---") : raw;
      return md.render(fillAboutPlaceholders(body).trim());
    } catch (_) {
      return "";
    }
  });

  /* ---------- 5. Collections & ignores ---------- */
  eleventyConfig.addCollection("portfolio", (api) =>
    api.getFilteredByGlob("src/content/portfolio/*/index.md").sort((a, b) => {
      const ya = a.data.year || 0;
      const yb = b.data.year || 0;
      return yb !== ya ? yb - ya : (a.data.title || "").localeCompare(b.data.title || "");
    })
  );

  eleventyConfig.addCollection("blog", (api) =>
    api
      .getFilteredByGlob("src/content/blog/*/index.md")
      .sort((a, b) => (b.data.date || 0) - (a.data.date || 0))
  );

  eleventyConfig.addCollection("papers", (api) =>
    api.getFilteredByGlob("src/content/papers/*/paper.md")
  );

  eleventyConfig.ignores.add("src/content/about.md");
  eleventyConfig.ignores.add("src/content/papers/*/index.md");
  eleventyConfig.ignores.add("src/_lib/**");

  return {
    dir: {
      input: "src",
      output: OUT_DIR,
      includes: "_includes",
      data: "_data",
    },
    templateFormats: ["njk", "md", "html", "11ty.js", "xml", "txt"],
    markdownTemplateEngine: false,
    htmlTemplateEngine: "njk",
    pathPrefix: process.env.PATH_PREFIX || "/",
    ignores: ["**/._*", "**/_archive/**"],
  };
};
