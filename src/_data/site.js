// =============================================================================
//  MeteoHub · 全局站点数据（唯一真源）
//  模板、JSON-LD、feed、sitemap、BibTeX/RIS 全部由此派生。
//  注意：不可 require 第三方包（CI 的 verify-live job 无 node_modules）。
// =============================================================================
const fs = require("fs");
const path = require("path");
const { OWNER_ORCID, IDENTITY_SAMEAS } = require("../../scripts/lib/identity.cjs");
const { isDraft, topLevelScalars } = require("../eleventy-draft.cjs");

const IDENTITY_BY_HOST = {
  "github.com": "GitHub",
  "orcid.org": "ORCID",
  "www.researchgate.net": "ResearchGate",
  "blog.csdn.net": "CSDN",
  "openalex.org": "OpenAlex",
};
const SOCIAL_ORDER = ["github.com", "orcid.org", "www.researchgate.net", "blog.csdn.net"];

const identityUrl = (host) => {
  const hit = IDENTITY_SAMEAS.find((u) => {
    try {
      return new URL(u).host === host;
    } catch {
      return false;
    }
  });
  return hit || null;
};

const TRMM_CODE_REPO = "https://github.com/oldsixxiaolv/Manuscript_Lvyh";
const DATASET_DOI = "10.5281/zenodo.18041880";
const DATASET_URL = "https://doi.org/" + DATASET_DOI;
const DATASET_TYPE = "Dataset";
const SITE_TITLE = "Yihang Lyu";
const FEED_TITLE_SUFFIX = "Publications and notes";

/** 内容目录里标了 draft 的论文 pubKey 集合（用于过滤所有对外出口）。 */
function draftPubKeys() {
  const out = new Set();
  const dir = path.join(__dirname, "..", "content", "papers");
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith("._") || e.name === ".DS_Store" || !e.isDirectory()) continue;
    const f = path.join(dir, e.name, "paper.md");
    try {
      const data = topLevelScalars(fs.readFileSync(f, "utf8"));
      if (data.pubKey && isDraft(data)) out.add(String(data.pubKey));
    } catch {
      // 读不出则当作非草稿
    }
  }
  return out;
}

const DRAFT_PUB_KEYS = draftPubKeys();

module.exports = {
  title: SITE_TITLE,
  shortTitle: "MeteoHub",
  feedTitle: `${SITE_TITLE} · ${FEED_TITLE_SUFFIX}`,
  tagline: "Thunderstorms, lightning, and the physics of extreme precipitation.",
  description:
    "PhD student at the Institute of Atmospheric Physics, Chinese Academy of Sciences. Notes on thunderstorm lightning, data assimilation, and extreme precipitation.",

  // 用户站仓库 oldsixxiaolv.github.io，自定义域名铺在根路径 `/`
  url: "https://github.lvyihang.top",

  hosts: {
    domain: "lvyihang.top",
    entries: [
      {
        host: "github.lvyihang.top",
        status: "active",
        note: "本站的正式地址（site.url 就是它），内容铺在域名根 /",
      },
      {
        host: "lvyihang.top",
        status: "inactive",
        note: "2026-12-13 实测 HTTP 502，本站不用它。",
      },
      {
        host: "www.lvyihang.top",
        status: "inactive",
        note: "2026-12-13 实测 HTTP 502，本站不用它。",
      },
    ],
  },

  locale: "en",
  buildYear: new Date().getFullYear(),
  ogImage: "/assets/img/og/og-1200x630.jpg",

  drive: {
    label: "Cloud drive",
    url: null,
  },

  // 主导航真源（各页面 front matter 的 eleventyNavigation.order 须与此对齐）
  nav: [
    { label: "Home", href: "/" },
    { label: "Papers", href: "/papers/" },
    { label: "Blog", href: "/blog/" },
    { label: "About", href: "/about/" },
  ],

  // ===========================================================================
  //  作者信息
  // ===========================================================================
  author: {
    name: "Yihang Lyu",
    nameAsPublished: "Yihang Lyu",
    givenName: "Yihang",
    familyName: "Lyu",
    alternateName: "吕亦航",
    fullName: "吕亦航",

    jobTitle: "PhD Student",
    role: "PhD Student",

    affiliation: "中科院大气物理研究所",
    affiliationShort: "IAP-CAS",
    affiliationUrl: "https://iap.cas.cn/",
    affiliationEn: "Institute of Atmospheric Physics, Chinese Academy of Sciences",

    affiliations: [
      { short: "IAP-CAS", name: "中科院大气物理研究所", en: "Institute of Atmospheric Physics, CAS" },
      { short: "LZU", name: "兰州大学", en: "Lanzhou University" },
    ],

    research: "雷暴雷电 · 数据同化 · 机器学习 · 极端降水",
    researchEn: "Thunderstorm Lightning · Data Assimilation · Machine Learning · Extreme Precipitation",

    currentFocus: "华北极端降水",
    currentFocusEn: "Extreme precipitation over North China",

    focusPillars: [
      "Lightning & convective structure",
      "Radar and satellite retrievals",
      "Data assimilation",
    ],
    focusTools: ["TRMM · GPM", "Zenodo · ORCID"],

    bio:
      "PhD student at the Institute of Atmospheric Physics, Chinese Academy of Sciences. " +
      "I work on thunderstorm lightning and the convective structure behind it — how lightning " +
      "observations can be assimilated to improve forecasts, and how machine learning can help " +
      "read stage-dependent storm behaviour out of radar and lightning records. " +
      "Currently focused on extreme precipitation over North China.",

    email: "lvyihang26@mails.ucas.ac.cn",
    github: identityUrl("github.com"),
    orcid: OWNER_ORCID,
    csdn: identityUrl("blog.csdn.net"),
    researchgate: identityUrl("www.researchgate.net"),
    zenodo: DATASET_URL,
    zenodoDoi: DATASET_DOI,
    zenodoType: DATASET_TYPE,
    openalex: identityUrl("openalex.org"),

    twitterSite: null,
    twitterCreator: null,

    repo: "https://github.com/oldsixxiaolv/oldsixxiaolv.github.io",
    repoBranch: "main",
    paperCodeRepo: TRMM_CODE_REPO,

    education: [
      {
        period: "2026—",
        degree: "PhD",
        field: "Atmospheric Science",
        institution: "University of Chinese Academy of Sciences",
        institutionShort: "UCAS",
        detail: "Institute of Atmospheric Physics, Chinese Academy of Sciences",
      },
      {
        period: "2022–2026",
        degree: "BSc",
        field: "Atmospheric Science",
        institution: "Lanzhou University",
        institutionShort: "LZU",
        detail: "College of Atmospheric Sciences",
      },
    ],

    sameAs: IDENTITY_SAMEAS,

    knowsAbout: [
      "Thunderstorm Lightning",
      "Data Assimilation",
      "Machine Learning",
      "Extreme Precipitation",
      "Radar Remote Sensing",
      "Severe Convection",
      "Atmospheric Dynamics",
      "Satellite Precipitation Retrieval",
    ],

    photo: {
      portrait: "/assets/img/author/portrait.jpg",
      portraitSmall: "/assets/img/author/portrait-sm.jpg",
      portraitWebp: "/assets/img/author/portrait.webp",
      portraitSmallWebp: "/assets/img/author/portrait-sm.webp",
      portraitSize: { width: 600, height: 750 },
      alt: "Yihang Lyu",
    },

    skills: [
      {
        group: "Languages & Platforms",
        items: [
          { name: "Python", level: "proficient" },
          { name: "Fortran", level: "proficient" },
          { name: "Linux / Ubuntu", level: "proficient" },
          { name: "WRF model", level: "familiar" },
          { name: "LaTeX", level: "proficient" },
        ],
      },
      {
        group: "Data & Modelling",
        items: [
          { name: "xarray", level: "proficient" },
          { name: "NumPy / Pandas", level: "proficient" },
          { name: "Cartopy", level: "proficient" },
          { name: "netCDF", level: "proficient" },
          { name: "Dask", level: "familiar" },
          { name: "SPSS / STATA", level: "proficient" },
        ],
      },
      {
        group: "Visualisation",
        items: [
          { name: "Matplotlib", level: "proficient" },
          { name: "Leaflet", level: "proficient" },
          { name: "Origin", level: "proficient" },
          { name: "ArcGIS / QGIS", level: "familiar" },
        ],
      },
      {
        group: "Workflow",
        items: [
          { name: "Git", level: "proficient" },
          { name: "Docker", level: "familiar" },
          { name: "GitHub Actions", level: "familiar" },
          { name: "Python (scientific stack)", level: "proficient" },
        ],
      },
    ],
  },

  // ===========================================================================
  //  论文与科研产出
  // ===========================================================================
  publications: [
    {
      key: "trmm-stages",
      slug: "trmm-thunderstorm-stages",

      title:
        "New Insights From TRMM Legacy: Stage-Dependent Relationships Between Lightning and Convective Structure in Thunderstorms Over Tropical Africa",

      authorList: [
        { name: "Xueke Wu", given: "Xueke", family: "Wu", orcid: "0000-0001-6144-0120" },
        { name: "Yihang Lyu", given: "Yihang", family: "Lyu", orcid: "0009-0005-3511-0546" },
        { name: "Xiaoqun Hu", given: "Xiaoqun", family: "Hu", orcid: null },
        { name: "Zihao Zhang", given: "Zihao", family: "Zhang", orcid: null },
        { name: "Yuhang Hu", given: "Yuhang", family: "Hu", orcid: null },
        { name: "Guohao Hu", given: "Guohao", family: "Hu", orcid: "0009-0002-2576-1108" },
        { name: "Xingyi Lin", given: "Xingyi", family: "Lin", orcid: null },
      ],

      journal: "Journal of Geophysical Research: Atmospheres",
      shortJournal: "JGR Atmospheres",
      publisher: "American Geophysical Union (AGU)",
      issn: { print: "2169-897X", electronic: "2169-8996" },
      volume: "131",
      issue: "11",
      articleNumber: "e2026JD046836",
      pages: null,
      year: 2026,
      month: 6,
      doi: "10.1029/2026JD046836",
      url: "https://agupubs.onlinelibrary.wiley.com/doi/10.1029/2026JD046836",
      pdf: "https://agupubs.onlinelibrary.wiley.com/doi/pdf/10.1029/2026JD046836",
      dates: {
        received: "2026-04-04",
        accepted: "2026-05-22",
        published: "2026-06-01",
        publishedOnline: "2026-06-01",
        publishedPrint: "2026-06-16",
      },
      abstract:
        "The Tropical Rainfall Measuring Mission (TRMM) satellite provides simultaneous " +
        "radar and lightning observations, offering critical insights into severe convection " +
        "across regional and global scales; however, its snapshot nature constrains research on " +
        "thunderstorm evolution. To address this, establishing a clustering framework is " +
        "essential for understanding the stage-dependent relationship between lightning and " +
        "radar echo structural features and for improving lightning parameterization schemes. " +
        "Using 16 years of TRMM observations from tropical Africa, the global hotspot for " +
        "lightning and thunderstorms, we developed a machine learning-based K-means clustering " +
        "method that classifies snapshot thunderstorms by their radar echo structure. Based on " +
        "this classification, compact storms were further grouped into three clusters, which " +
        "effectively capture the physical processes of thunderstorm evolution and are " +
        "consistent with the known life cycle characteristics; therefore, they are identified as " +
        "Pre-Mature, Mature, and Post-Mature stages. Mature-stage storms are, unsurprisingly, the " +
        "strongest. In comparison, the other two stages, reflecting the trade-off between " +
        "convective intensity and horizontal scale, Pre-Mature storms show smaller horizontal " +
        "scales yet higher lightning density (per unit area) despite comparable lightning flash " +
        "rates, while Post-Mature storms exhibit the reverse (larger scales accompanied by lower " +
        "lightning density). Accordingly, the stage-dependent relationships between lightning " +
        "activity and convective intensity are examined. Similar correlation coefficients, but " +
        "distinct linear fitting parameters, are observed across stages, revealing stage-specific " +
        "electrification mechanisms and emphasizing the necessity of stage-dependent analysis. By " +
        "emphasizing stage-dependent analysis, this work advances the understanding of severe " +
        "storm dynamics over tropical Africa and extends the utility of snapshot observations " +
        "from precipitation radar onboard low-Earth-orbit satellites.",
      keyPoints: [
        "Convective precipitation ratio is an effective statistical metric for distinguishing thunderstorm life stages",
        "TRMM-observed thunderstorm snapshots can be classified into different life stages using convective structural characteristics",
        "Relationship between lightning and convective structures in thunderstorms depends heavily on the life stage of thunderstorm",
      ],
      plainLanguageSummary:
        "Lightning acts as an excellent indicator of the convective intensity of thunderstorms. Establishing " +
        "robust, reliable relationships between lightning and convective intensity parameters plays a crucial " +
        "role in improving our understanding of the dynamical-microphysical-electrical interactions within " +
        "thunderclouds. However, this relationship changes as thunderstorm evolves through its lifecycle. To " +
        "address the limitations of Tropical Rainfall Measuring Mission (TRMM) snapshot observations in " +
        "studying stage-dependent thunderstorms, we developed a machine learning-based clustering method for " +
        "identifying thunderstorm life stages from such snapshots. This method effectively classifies compact " +
        "storms, which account for 81% of the total thunderstorm population, into three distinct stages, and " +
        "the corresponding stage-dependent characteristics are consistent with the known features of " +
        "thunderstorm evolution. The significant differences in fitted relationships underscore the imperative " +
        "for stage-dependent analysis of lightning activity and convective structures derived from snapshot " +
        "thunderstorm features. This study utilizes snapshot radar structural features of thunderstorms to " +
        "propose an improved clustering framework, thereby providing a new perspective for improving lightning " +
        "parameterization and extending the applicability of spaceborne radar observations from low-Earth-orbit " +
        "satellites such as TRMM.",
      keywords: [
        "thunderstorm",
        "lightning",
        "TRMM",
        "radar echo structure",
        "convective organization",
        "data assimilation",
        "machine learning",
        "tropical Africa",
      ],
      openAccess: false,
      status: "published",
      role: "co",
      affiliation: "Lanzhou University",
      affiliationZh: "兰州大学 · 干旱区教育部重点实验室",
      software: {
        label: "Thunderstorms stage identification",
        registeredTitle:
          "New Insights from TRMM Legacy: Stage-Dependent Relationships Between " +
          "Lightning and Convective Structure in Thunderstorms Over Tropical Africa",
        author: "Lyu, Y. (2025)",
        doi: DATASET_DOI,
        url: DATASET_URL,
        resourceType: DATASET_TYPE,
        version: "2.0",
        publisher: "Zenodo",
        license: "CC BY 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
        citeTitle: "Thunderstorms stage identification",
        citeYear: 2025,
        citeAuthor: "Lyu, Yihang",
        citeVersion: null,
        conceptDoi: "10.5281/zenodo.16662143",
        conceptUrl: "https://doi.org/10.5281/zenodo.16662143",
        // 文件名与校验值逐字取自 Zenodo v2.0 API（保留原样拼写 refences）
        files: [
          {
            name: "Thunderstorm_life_stages_refences_Byers(1949).pdf",
            bytes: 3032987,
            md5: "5acccbea49b5522de089f8a07a3ac134",
            url:
              "https://zenodo.org/api/records/18041880/files/" +
              "Thunderstorm_life_stages_refences_Byers(1949).pdf/content",
          },
          {
            name: "TRMM_tropical_convection_dataset_202512.hdf.zip",
            bytes: 422858876,
            md5: "cff511fb23fc4d5ed49d30f8d2c0e2df",
            url:
              "https://zenodo.org/api/records/18041880/files/" +
              "TRMM_tropical_convection_dataset_202512.hdf.zip/content",
          },
          {
            name: "TRMM_tropical_convection_dataset.zip",
            bytes: 417954218,
            md5: "944c784b00658aedf198e8e2fd620af9",
            url:
              "https://zenodo.org/api/records/18041880/files/" +
              "TRMM_tropical_convection_dataset.zip/content",
          },
        ],
        totalBytes: 843846081,
      },
      code: TRMM_CODE_REPO,
      capsule: {
        label: "Code Ocean capsule",
        doi: "10.24433/CO.6720035.v1",
        url: "https://codeocean.com/capsule/5084350/tree/v1",
        resourceType: "Capsule",
        dataciteType: "Software",
        version: "1.0",
        publisher: "Code Ocean",
        license: "Apache-2.0",
        licenseUrl: "http://www.apache.org/licenses/LICENSE-2.0",
        citeTitle:
          "New Insights from TRMM Legacy: Stage-Dependent Relationships Between " +
          "Lightning and Convective Structure in Thunderstorms Over Tropical Africa",
        citeYear: 2026,
        citeAuthor: "Lyu, Yihang",
        citeVersion: "1.0",
      },
      funding: [
        { id: "42275068", agency: "National Natural Science Foundation of China" },
        { id: "20250030065", agency: "National Innovation and Entrepreneurship Training Program" },
      ],
      figure: {
        src: "/assets/img/publications/trmm-fig10.jpg",
        webp: "/assets/img/publications/trmm-fig10.webp",
        webpSmall: "/assets/img/publications/trmm-fig10-sm.webp",
        width: 1400,
        height: 745,
        alt:
          "Fig. 10 — Three-dimensional structural profiles of Pre-Mature, Mature and Post-Mature thunderstorms (a, violin plots stratified by 20/30/40 dBZ) and the corresponding cumulative distributions of lightning rate and 40 dBZ flash density (b–d).",
        caption:
          "Mean three-dimensional structural features (a) and lightning activity (b–d) for different thunderstorm stages based on TRMM satellite data.",
      },
    },
  ],

  social: [
    ...SOCIAL_ORDER.map((host) => {
      const href = identityUrl(host);
      return href ? { label: IDENTITY_BY_HOST[host], href } : null;
    }).filter(Boolean),
    { label: "Email", href: "mailto:lvyihang26@mails.ucas.ac.cn" },
  ],
};

// 过滤标了 draft: true 的论文；_publicationsAll 仅保留供草稿防泄漏门禁核对
const PUBLICATIONS_ALL = module.exports.publications;
module.exports.publications = PUBLICATIONS_ALL.filter(
  (p) => !DRAFT_PUB_KEYS.has(String(p && p.key))
);
module.exports._publicationsAll = PUBLICATIONS_ALL;
