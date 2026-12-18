/**
 * MeteoHub · Date, text, git-lastmod, feed, chart & relative-URL filters.
 * Uses native JS Date (UTC) — zero dependency on luxon.
 */
const { expectedLastmod, toRel: repoRelOf } = require("../../scripts/lib/page-deps.cjs");
const { renderChartPanel } = require("../../scripts/lib/chart-svg.cjs");

function parseUtcDate(value) {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  const s = String(value || "").trim();
  if (!s) return null;
  // Pure calendar date YYYY-MM-DD -> explicit UTC midnight
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function formatDateUtc(value, fmt = "yyyy-LL-dd") {
  if (!value) return "";
  const d = parseUtcDate(value);
  if (!d) return String(value);
  const pad = (n, len = 2) => String(n).padStart(len, "0");
  const tokens = {
    yyyy: String(d.getUTCFullYear()),
    LL: pad(d.getUTCMonth() + 1),
    MM: pad(d.getUTCMonth() + 1),
    dd: pad(d.getUTCDate()),
    HH: pad(d.getUTCHours()),
    mm: pad(d.getUTCMinutes()),
    ss: pad(d.getUTCSeconds()),
  };
  return String(fmt).replace(/yyyy|LL|MM|dd|HH|mm|ss/g, (t) => tokens[t]);
}

function toMs(value) {
  if (!value) return 0;
  const d = value instanceof Date ? value : new Date(value);
  const t = d.getTime();
  return isNaN(t) ? 0 : t;
}

function registerCoreFilters(eleventyConfig) {
  eleventyConfig.addFilter("date", formatDateUtc);

  eleventyConfig.addFilter("readingTime", (content, wordsPerMin = 200) => {
    if (!content) return 1;
    return Math.max(1, Math.ceil(String(content).length / wordsPerMin));
  });

  eleventyConfig.addFilter("excerpt", (content, n = 80) => {
    if (!content) return "";
    const text = String(content)
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_\-\[\]\(\)`>]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text.length > n ? text.slice(0, n) + "…" : text;
  });

  eleventyConfig.addFilter("year", (value) => {
    if (!value) return new Date().getFullYear();
    const d = value instanceof Date ? value : new Date(value);
    return d.getFullYear();
  });

  eleventyConfig.addFilter("statusLabel", (s) => {
    return { finished: "已完成", reading: "精读中", queued: "待整理" }[s] || s || "";
  });

  eleventyConfig.addFilter("dateToRfc822", (value) => {
    if (!value) return "";
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? "" : d.toUTCString();
  });

  eleventyConfig.addFilter("dateToIso", (value) => {
    if (!value) return "";
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? "" : d.toISOString();
  });

  // Single timestamp per build so robots.txt and feed.xml share the exact instant
  let buildStampValue = null;
  eleventyConfig.addFilter("buildStamp", () => {
    if (buildStampValue === null) buildStampValue = new Date().toISOString();
    return buildStampValue;
  });

  eleventyConfig.addFilter("lastCommitTime", (inputPath) => {
    if (!inputPath) return "";
    const rel = repoRelOf(inputPath);
    if (!rel) return "";
    const { time } = expectedLastmod(rel);
    return time || "";
  });

  eleventyConfig.addFilter("repoRelPath", (inputPath) => {
    if (!inputPath) return "";
    return repoRelOf(inputPath) || "";
  });

  eleventyConfig.addFilter("head", (arr, n = 3) => {
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, n);
  });

  eleventyConfig.addFilter("feedItems", (pubs, posts, ownerName) => {
    const items = [];
    for (const p of Array.isArray(pubs) ? pubs : []) {
      if (!p || !p.title) continue;
      items.push({
        kind: "paper",
        title: p.title,
        path: p.slug ? `/papers/${p.slug}/` : "/papers/",
        date: (p.dates && p.dates.published) || p.date || null,
        description: p.abstract || "",
        creators: (Array.isArray(p.authorList) ? p.authorList : [])
          .map((a) => a && a.name)
          .filter(Boolean),
        categories: Array.isArray(p.keywords) ? p.keywords : [],
        doi: p.doi || "",
      });
    }
    for (const post of Array.isArray(posts) ? posts : []) {
      const d = (post && post.data) || {};
      const cats = (Array.isArray(d.tags) ? d.tags : []).filter((t) => t && t !== "blog");
      items.push({
        kind: "note",
        title: d.title || "",
        path: (post && post.url) || "",
        date: (post && post.date) || null,
        description: d.excerpt || "",
        creators: ownerName ? [ownerName] : [],
        categories: cats,
        doi: "",
      });
    }
    return items.sort((a, b) => toMs(b.date) - toMs(a.date));
  });

  eleventyConfig.addFilter("chartPanel", (data, panel) => {
    if (!data || !panel) return "";
    return renderChartPanel(data, panel);
  });

  // Relative URLs for normal pages; root-absolute for 404 (GitHub Pages serves 404 at arbitrary depth)
  eleventyConfig.addFilter("relUrl", function (url, pageUrl) {
    const target = String(url);
    if (
      /^[a-z][a-z0-9+.-]*:/i.test(target) ||
      target.startsWith("//") ||
      target.startsWith("#") ||
      target.startsWith("?")
    ) {
      return target;
    }
    const clean = target.replace(/^\/+/, "");
    if (this && this.ctx && this.ctx.is404) {
      return "/" + clean;
    }
    const here = pageUrl || (this && this.page && this.page.url) || "/";
    const depth = Math.max(0, here.replace(/[^/]/g, "").length - 1);
    const prefix = "../".repeat(depth);
    return clean ? prefix + clean : prefix || "./";
  });
}

module.exports = { registerCoreFilters, formatDateUtc };
