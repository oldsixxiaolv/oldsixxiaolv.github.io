/**
 * MeteoHub · Schema.org JSON-LD builders & image URL/MIME filters.
 */
const MEDIA_TYPES = {
  pdf: "application/pdf",
  zip: "application/zip",
  gz: "application/gzip",
  tar: "application/x-tar",
  h5: "application/x-hdf5",
  hdf5: "application/x-hdf5",
  nc: "application/x-netcdf",
  csv: "text/csv",
  txt: "text/plain",
  json: "application/json",
};

function mediaTypeFor(name) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ""));
  if (!m) return null;
  return MEDIA_TYPES[m[1].toLowerCase()] || "application/octet-stream";
}

function fundingProps(funding) {
  if (!Array.isArray(funding) || !funding.length) return null;
  const funders = [];
  const grants = [];
  for (const f of funding) {
    if (!f || !f.agency || !f.id) continue;
    const funder = { "@type": "Organization", name: f.agency };
    funders.push(funder);
    grants.push({
      "@type": "Grant",
      name: `${f.agency} No. ${f.id}`,
      funder: { ...funder },
      award: f.id,
    });
  }
  return funders.length ? { funder: funders, grant: grants } : null;
}

function makeOwnerMatcher(author) {
  const A = author || {};
  const ownerName = A.nameAsPublished || A.name || "";
  const ownerOrcidId = (A.orcid || "").split("/").pop().trim();
  return (a) =>
    (ownerOrcidId && a && a.orcid && String(a.orcid).trim() === ownerOrcidId) ||
    (ownerName && a && a.name === ownerName);
}

function jsonLdArticles(pubs, author, excludeKey, siteUrl) {
  if (!Array.isArray(pubs) || !pubs.length) return [];
  const A = author || {};
  const ownerOrcid = A.orcid || "";
  const isOwnerAuthor = makeOwnerMatcher(A);
  const ownerPersonId = `${siteUrl || ""}/#person`;
  const ownerHomeUrl = `${siteUrl || ""}/`;
  const list = excludeKey ? pubs.filter((p) => p && p.key !== excludeKey) : pubs;

  return list.map((p) => {
    const authorList =
      Array.isArray(p.authorList) && p.authorList.length
        ? p.authorList
        : String(p.authors || "")
            .split(",")
            .map((n) => n.trim())
            .filter(Boolean)
            .map((n) => ({ name: n, orcid: null }));

    const authors = authorList.map((a) => {
      const person = { "@type": "Person", name: a.name };
      if (a.orcid) person.sameAs = `https://orcid.org/${a.orcid}`;
      if (isOwnerAuthor(a)) {
        if (Array.isArray(A.sameAs) && A.sameAs.length) person.sameAs = [...A.sameAs];
        else if (ownerOrcid) person.sameAs = ownerOrcid;
        person["@id"] = ownerPersonId;
        person.url = ownerHomeUrl;
      }
      return person;
    });

    const article = {
      "@type": "ScholarlyArticle",
      headline: p.title,
      name: p.title,
      author: authors,
    };
    if (siteUrl && p.slug) article["@id"] = `${siteUrl}/papers/${p.slug}/`;
    if (p.url) article.url = p.url;
    else if (p.doi) article.url = `https://doi.org/${p.doi}`;
    if (p.journal) article.isPartOf = { "@type": "Periodical", name: p.journal };
    if (p.year) {
      article.datePublished = p.month
        ? `${p.year}-${String(p.month).padStart(2, "0")}`
        : String(p.year);
    }
    if (p.volume) article.volume = p.volume;
    if (p.issue) article.issue = p.issue;
    if (p.pages || p.articleNumber) article.pageStart = p.pages || p.articleNumber;
    if (p.doi) {
      article.identifier = `https://doi.org/${p.doi}`;
      article.sameAs = `https://doi.org/${p.doi}`;
    }
    if (p.pdf) {
      article.encoding = {
        "@type": "MediaObject",
        contentUrl: p.pdf,
        encodingFormat: "application/pdf",
      };
    }
    if (p.abstract) article.abstract = p.abstract;
    if (p.openAccess !== undefined) article.isAccessibleForFree = !!p.openAccess;
    if (p.issn) {
      const issn = [p.issn.print, p.issn.electronic].filter(Boolean);
      if (issn.length) article.issn = issn;
    }
    if (p.publisher) article.publisher = { "@type": "Organization", name: p.publisher };
    if (Array.isArray(p.keywords) && p.keywords.length) article.keywords = [...p.keywords];
    const fp = fundingProps(p.funding);
    if (fp) {
      article.funder = fp.funder;
      article.grant = fp.grant;
    }
    return article;
  });
}

function buildItemList(listId, listName, entries) {
  const list = entries.filter((e) => e && e.slug);
  if (!list.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": listId,
    name: listName,
    numberOfItems: list.length,
    itemListElement: list.map((e, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: e.title || "",
      item: { "@id": e.itemId },
    })),
  };
}

function jsonLdItemList(pubs, siteUrl) {
  if (!Array.isArray(pubs) || !pubs.length) return null;
  const base = siteUrl || "";
  return buildItemList(
    `${base}/papers/#list`,
    "Publications",
    pubs.map((p) => ({
      slug: p && p.slug,
      title: p && p.title,
      itemId: `${base}/papers/${(p && p.slug) || ""}/`,
    }))
  );
}

function jsonLdBlogItemList(posts, siteUrl, listName) {
  if (!Array.isArray(posts) || !posts.length) return null;
  const base = siteUrl || "";
  return buildItemList(
    `${base}/blog/#list`,
    listName || "Technical notes",
    posts.map((p) => ({
      slug: (p && p.url) || "",
      title: p && p.data ? p.data.title : "",
      itemId: `${base}${(p && p.url) || ""}`,
    }))
  );
}

function coverImageUrl(cover, siteUrl, pageUrl, fallback) {
  const base = siteUrl || "";
  if (!cover) return fallback ? `${base}${fallback}` : "";
  const c = String(cover).trim();
  if (!c) return fallback ? `${base}${fallback}` : "";
  if (/^https?:\/\//i.test(c)) return c;
  if (c.startsWith("/")) return `${base}${c}`;
  return `${base}${pageUrl || ""}${c}`;
}

function imageMime(url) {
  const raw = String(url || "").split("?")[0].split("#")[0];
  const dot = raw.lastIndexOf(".");
  const ext = dot >= 0 ? raw.slice(dot + 1).toLowerCase() : "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "svg":
      return "image/svg+xml";
    default:
      return "image/png";
  }
}

function jsonLdPaper(pub, siteData, pageUrl, opts) {
  if (!pub) return null;
  const A = (siteData && siteData.author) || {};
  const siteUrl = (siteData && siteData.url) || "";
  const selfUrl = `${siteUrl}${pageUrl || ""}`;
  const ownerName = A.nameAsPublished || A.name || "";
  const isOwnerAuthor = makeOwnerMatcher(A);

  const authorList = Array.isArray(pub.authorList) ? pub.authorList : [];
  const authors = authorList.map((a) => {
    const person = { "@type": "Person", name: a.name };
    if (isOwnerAuthor(a)) {
      if (A.sameAs) person.sameAs = A.sameAs;
      if (A.alternateName || A.fullName) person.alternateName = A.alternateName || A.fullName;
      if (A.jobTitle || A.role) person.jobTitle = A.jobTitle || A.role;
      person.url = `${siteUrl}/`;
      person["@id"] = `${siteUrl}/#person`;
    } else if (a.orcid) {
      person.sameAs = `https://orcid.org/${a.orcid}`;
    }
    return person;
  });

  const article = {
    "@type": "ScholarlyArticle",
    "@id": selfUrl,
    headline: pub.title,
    name: pub.title,
    url: selfUrl,
  };
  if (pub.year) {
    article.datePublished =
      pub.dates && pub.dates.published ? pub.dates.published : `${pub.year}-01-01`;
  }
  const o = opts || {};
  if (o.coverUrl) article.image = o.coverUrl;
  if (o.modified) article.dateModified = o.modified;
  article.inLanguage = "en";
  if (pub.openAccess !== undefined) article.isAccessibleForFree = !!pub.openAccess;
  if (authors.length) article.author = authors;
  if (pub.journal) {
    const periodical = { "@type": "Periodical", name: pub.journal };
    if (pub.issn) {
      const issn = [pub.issn.print, pub.issn.electronic].filter(Boolean);
      if (issn.length) periodical.issn = issn;
    }
    article.isPartOf = periodical;
  }
  if (pub.publisher) article.publisher = { "@type": "Organization", name: pub.publisher };
  if (pub.volume) article.volume = pub.volume;
  if (pub.issue) article.issue = pub.issue;
  if (pub.pages || pub.articleNumber) article.pageStart = pub.pages || pub.articleNumber;
  if (pub.doi) {
    article.identifier = `https://doi.org/${pub.doi}`;
    article.sameAs = `https://doi.org/${pub.doi}`;
  }
  if (pub.pdf) {
    article.encoding = {
      "@type": "MediaObject",
      contentUrl: pub.pdf,
      encodingFormat: "application/pdf",
    };
  }
  if (pub.abstract) article.abstract = pub.abstract;
  if (Array.isArray(pub.keywords) && pub.keywords.length) article.keywords = pub.keywords;
  article.mainEntityOfPage = { "@id": `${selfUrl}#webpage` };
  const fp = fundingProps(pub.funding);
  if (fp) {
    article.funder = fp.funder;
    article.grant = fp.grant;
  }

  const creator = { "@type": "Person", name: ownerName };
  if (A.sameAs) creator.sameAs = A.sameAs;
  creator["@id"] = `${siteUrl}/#person`;
  creator.url = `${siteUrl}/`;
  const resources = [];

  const sw = pub.software;
  if (sw && sw.doi && sw.url) {
    const dataset = {
      "@type": "Dataset",
      "@id": `https://doi.org/${sw.doi}`,
      name: sw.registeredTitle || sw.citeTitle || sw.label,
      url: sw.url,
      identifier: `https://doi.org/${sw.doi}`,
      sameAs: `https://doi.org/${sw.doi}`,
      creator: { ...creator },
      isPartOf: { "@id": selfUrl },
    };
    if (sw.version) dataset.version = sw.version;
    if (sw.publisher) dataset.publisher = { "@type": "Organization", name: sw.publisher };
    if (sw.licenseUrl || sw.license) dataset.license = sw.licenseUrl || sw.license;
    if (Array.isArray(pub.keywords) && pub.keywords.length) dataset.keywords = pub.keywords;
    if (Array.isArray(sw.files) && sw.files.length) {
      dataset.distribution = sw.files.map((f) => {
        const dl = { "@type": "DataDownload", name: f.name };
        if (f.url) dl.contentUrl = f.url;
        const mt = mediaTypeFor(f.name);
        if (mt) dl.encodingFormat = mt;
        if (Number.isFinite(f.bytes)) dl.contentSize = String(f.bytes);
        if (f.md5) dl.description = `md5:${f.md5}`;
        return dl;
      });
    }
    if (sw.conceptDoi) dataset.isVersionOf = { "@id": `https://doi.org/${sw.conceptDoi}` };
    resources.push(dataset);
  }

  const cap = pub.capsule;
  if (cap && cap.doi && cap.url) {
    const code = {
      "@type": "SoftwareSourceCode",
      "@id": `https://doi.org/${cap.doi}`,
      name: cap.citeTitle || cap.label,
      url: cap.url,
      identifier: `https://doi.org/${cap.doi}`,
      sameAs: `https://doi.org/${cap.doi}`,
      codeRepository: cap.url,
      creator: { ...creator },
      runtimePlatform: cap.publisher || "Code Ocean",
    };
    if (cap.version) code.version = cap.version;
    if (cap.publisher) code.publisher = { "@type": "Organization", name: cap.publisher };
    if (cap.licenseUrl || cap.license) code.license = cap.licenseUrl || cap.license;
    if (sw && sw.doi) code.isBasedOn = { "@id": `https://doi.org/${sw.doi}` };
    code.citation = { "@id": selfUrl };
    resources.push(code);
  }

  if (resources.length) {
    article.citation = resources.map((r) => ({ "@id": r["@id"] }));
  }

  return { "@context": "https://schema.org", "@graph": [article, ...resources] };
}

function jsonLdBlogPost(post, siteData, pageUrl, opts) {
  if (!post) return null;
  const siteUrl = (siteData && siteData.url) || "";
  const selfUrl = `${siteUrl}${pageUrl || ""}`;
  const o = opts || {};
  const node = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": selfUrl,
    url: selfUrl,
    headline: post.title || "",
  };
  if (post.description) node.description = post.description;
  if (post.date) node.datePublished = post.date;
  if (o.coverUrl) node.image = o.coverUrl;
  if (o.modified) node.dateModified = o.modified;
  node.inLanguage = (siteData && siteData.locale) || "en";
  node.author = { "@id": `${siteUrl}/#person` };
  node.publisher = { "@id": `${siteUrl}/#person` };
  node.isPartOf = { "@id": `${siteUrl}/#website` };
  node.mainEntityOfPage = { "@id": `${selfUrl}#webpage` };
  if (Array.isArray(post.keywords) && post.keywords.length) node.keywords = post.keywords;
  return node;
}

function registerJsonLdFilters(eleventyConfig) {
  eleventyConfig.addFilter("jsonLdArticles", jsonLdArticles);
  eleventyConfig.addFilter("jsonLdItemList", jsonLdItemList);
  eleventyConfig.addFilter("jsonLdBlogItemList", jsonLdBlogItemList);
  eleventyConfig.addFilter("coverImageUrl", coverImageUrl);
  eleventyConfig.addFilter("imageMime", imageMime);
  eleventyConfig.addFilter("jsonLdPaper", jsonLdPaper);
  eleventyConfig.addFilter("jsonLdBlogPost", jsonLdBlogPost);
}

module.exports = { registerJsonLdFilters };
