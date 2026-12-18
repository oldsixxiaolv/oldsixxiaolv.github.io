/**
 * MeteoHub · BibTeX & RIS citation formatters (pure functions).
 */
const BIB_MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

function formatLastFirst(name) {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2) return name;
  const last = parts.pop();
  return `${last}, ${parts.join(" ")}`;
}

function escBib(v) {
  return v == null ? "" : String(v).replace(/[&%$#_]/g, (c) => "\\" + c);
}

function pubByKey(pubs, key) {
  if (!Array.isArray(pubs) || !key) return null;
  return pubs.find((p) => p && p.key === key) || null;
}

function authorNames(pub) {
  const list = (pub && pub.authorList) || [];
  return list
    .map((a) => a.name || [a.given, a.family].filter(Boolean).join(" "))
    .filter(Boolean);
}

function authorBibtex(pub) {
  const list = (pub && pub.authorList) || [];
  return list
    .map((a) => formatLastFirst(a.name || [a.given, a.family].filter(Boolean).join(" ")))
    .join(" and ");
}

function bibtex(pub) {
  if (!pub) return "";

  let authors = "";
  if (Array.isArray(pub.authorList) && pub.authorList.length) {
    authors = authorBibtex(pub);
  } else {
    authors = String(pub.authors || "")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean)
      .map(formatLastFirst)
      .join(" and ");
  }

  const firstAuthor =
    (Array.isArray(pub.authorList) && pub.authorList.length
      ? pub.authorList[0].name
      : String(pub.authors || "").split(",")[0].trim()) || "";
  const surname = firstAuthor.split(/\s+/).pop() || "anon";
  const STOP = new Set(["the", "and", "for", "from", "with", "into", "over", "a", "an", "new"]);
  const word =
    String(pub.title || "")
      .split(/\s+/)
      .map((w) => w.replace(/[^A-Za-z0-9]/g, ""))
      .find((w) => w.length > 2 && !STOP.has(w.toLowerCase())) || "untitled";
  const key = `${surname}${pub.year || "nd"}${word}`.replace(/[^A-Za-z0-9]/g, "");

  const f = [];
  const put = (name, value) => {
    if (value == null || value === "") return;
    f.push(`  ${name.padEnd(8)} = {${value}},`);
  };
  put("author", authors);
  put("title", escBib(pub.title));
  put("journal", escBib(pub.journal || pub.shortJournal));
  put("publisher", escBib(pub.publisher));
  put("year", pub.year);
  if (pub.month) {
    const m = BIB_MONTHS[Number(pub.month) - 1];
    if (m) put("month", m);
  }
  put("volume", pub.volume);
  put("number", pub.issue);
  put("pages", pub.pages || pub.articleNumber);
  put("doi", pub.doi);
  put("url", pub.url);
  if (pub.issn) put("issn", pub.issn.print || pub.issn.electronic);
  if (Array.isArray(pub.keywords) && pub.keywords.length) {
    put("keywords", pub.keywords.map((k) => escBib(k)).join(", "));
  }
  if (
    Array.isArray(pub.authorList) &&
    pub.authorList.length &&
    pub.authorList.every((a) => a && a.orcid)
  ) {
    put("orcid", pub.authorList.map((a) => a.orcid).join(" "));
  }
  return `@article{${key},\n${f.join("\n")}\n}`;
}

function resourceBibtex(res, kind) {
  if (!res) return "";
  const type = kind === "software" ? "@software" : "@dataset";
  const surname = String(res.citeAuthor || "anon").split(",")[0].trim().split(/\s+/).pop();
  const STOP = new Set(["the", "and", "for", "from", "with", "into", "over", "a", "an", "of", "new"]);
  const word =
    String(res.citeTitle || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .find((w) => w && !STOP.has(w)) || "data";
  const key = `${String(surname || "anon").toLowerCase()}${res.citeYear || ""}${word}`;

  const f = [];
  const put = (k, v) => {
    if (v == null || v === "") return;
    f.push(`  ${k.padEnd(9)} = {${escBib(v)}},`);
  };
  put("author", res.citeAuthor);
  put("title", res.citeTitle);
  put("year", res.citeYear);
  put("publisher", res.publisher);
  put("version", res.citeVersion);
  put("doi", res.doi);
  put("url", res.url);
  put("license", res.license);
  put("keywords", res.keywords);
  return `${type}{${key},\n${f.join("\n")}\n}`;
}

function risLine(tag, value) {
  if (value == null) return null;
  const v = String(value).replace(/\s+/g, " ").trim();
  if (!v) return null;
  return `${tag}  - ${v}`;
}

function risRecord(type, lines) {
  return [`TY  - ${type}`, ...lines.filter(Boolean), "ER  -"].join("\n");
}

function ris(pub) {
  if (!pub) return "";
  const lines = [];
  const list =
    Array.isArray(pub.authorList) && pub.authorList.length
      ? pub.authorList
      : String(pub.authors || "")
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean)
          .map((n) => ({ name: n }));
  for (const a of list) {
    const name = a.name || [a.given, a.family].filter(Boolean).join(" ");
    const parts = name.split(/\s+/);
    const last = parts.length > 1 ? parts.pop() : "";
    lines.push(risLine("AU", last ? `${last}, ${parts.join(" ")}` : name));
  }
  lines.push(risLine("TI", pub.title));
  lines.push(risLine("T2", pub.journal || pub.shortJournal));
  lines.push(risLine("VL", pub.volume));
  lines.push(risLine("IS", pub.issue));
  lines.push(risLine("SP", pub.pages || pub.articleNumber));
  lines.push(risLine("PY", pub.year));
  if (pub.dates && pub.dates.published) {
    lines.push(risLine("DA", String(pub.dates.published).replace(/-/g, "/")));
  }
  lines.push(risLine("DO", pub.doi));
  lines.push(risLine("UR", pub.url));
  if (pub.issn) lines.push(risLine("SN", pub.issn.print || pub.issn.electronic));
  for (const k of Array.isArray(pub.keywords) ? pub.keywords : []) {
    lines.push(risLine("KW", k));
  }
  lines.push(risLine("LA", "en"));
  lines.push(risLine("PB", pub.publisher));
  return risRecord("JOUR", lines);
}

function resourceRis(res, kind) {
  if (!res) return "";
  const type = kind === "software" ? "COMP" : "DATA";
  const lines = [];
  for (const a of String(res.citeAuthor || "").split(/\s+and\s+/).filter(Boolean)) {
    lines.push(risLine("AU", a.trim()));
  }
  lines.push(risLine("TI", res.citeTitle));
  lines.push(risLine("PY", res.citeYear));
  lines.push(risLine("DO", res.doi));
  lines.push(risLine("UR", res.url));
  lines.push(risLine("PB", res.publisher));
  lines.push(risLine("ET", res.citeVersion));
  lines.push(risLine("LA", "en"));
  return risRecord(type, lines);
}

function registerCitationFilters(eleventyConfig) {
  eleventyConfig.addFilter("pubByKey", pubByKey);
  eleventyConfig.addFilter("authorNames", authorNames);
  eleventyConfig.addFilter("authorBibtex", authorBibtex);
  eleventyConfig.addFilter("bibtex", bibtex);
  eleventyConfig.addFilter("resourceBibtex", resourceBibtex);
  eleventyConfig.addFilter("ris", ris);
  eleventyConfig.addFilter("resourceRis", resourceRis);
}

module.exports = {
  registerCitationFilters,
  pubByKey,
  authorNames,
  authorBibtex,
  bibtex,
  resourceBibtex,
  ris,
  resourceRis,
};
