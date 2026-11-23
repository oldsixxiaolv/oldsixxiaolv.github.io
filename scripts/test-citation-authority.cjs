#!/usr/bin/env node
/**
 * 站内引文权威对账门禁（scripts/check-citation-authority.cjs）的本地夹具自测。
 *
 * 这个自测要证明三件事，缺一不可：
 *   ① 门禁**能变红** —— 每条判据各有一档注入，让它真的报出来；
 *   ② 门禁**红得准** —— 只断言「注入能变红」不够，那只说明门禁**有反应**，
 *      不说明红因来自**那一条判据**。所以每档红都同时断言两件事：
 *      · 该条判据的编号**必须出现在失败条目里**；
 *      · **其它**判据的编号**必须不出现**（否则就是同源缺陷，红因不纯）。
 *      再给每条判据补一档**负对照**：把门禁副本里的 `const CAn_ON = …`
 *      改成 false 之后，对应的注入必须**转绿** —— 才能证明红因确实是这一条
 *      判据判出来的。
 *   ③ 门禁**不假红** —— 归一化必须真的生效：权威记录里的 Unicode 连字符、
 *      多余空白、SPDX 形态的许可证、带 `/legalcode` 的许可证 URL，
 *      都**不得**被判成「不一致」（这些形态在真实权威记录里天天出现）。
 *
 * 夹具是**合成**的（自己的论文 / 数据集 / 权威记录），不读真实站点，
 * 也不读真实的权威快照 ⇒ 自测不依赖网络，也不受真实数据变化影响。
 * 注入全部打在副本上；跑完断言仓库里真的那份门禁原件**一个字节都没变**。
 *
 * 用法：node scripts/test-citation-authority.cjs
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(ROOT, "scripts", "check-citation-authority.cjs");

if (!fs.existsSync(GATE)) {
  console.error("站内引文权威对账门禁自测失败：找不到门禁原件 —— 坏跑。");
  process.exit(1);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-citation-authority-selftest-"));
const gateCopy = path.join(tmp, "check-citation-authority.cjs");
const beforeGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");

/* ---------------------------------------------------------------------------
 * 一、合成夹具：站内声明
 * ------------------------------------------------------------------------- */

const FIXTURE_DOI = "10.0000/fixture";
const FIXTURE_DS_DOI = "10.0000/dataset";
const FIXTURE_CONCEPT_DOI = "10.0000/concept";

function baseSite() {
  return {
    url: "https://example.invalid/",
    publications: [
      {
        key: "fixture",
        slug: "fixture",
        doi: FIXTURE_DOI,
        title: "Fixture Paper-Title",
        journal: "Fixture Journal",
        shortJournal: "Fix J",
        publisher: "Fixture Publisher",
        issn: { print: "1111-1111", electronic: "2222-2222" },
        volume: "7",
        issue: "3",
        articleNumber: "e0007",
        pages: null,
        year: 2026,
        month: 6,
        dates: {
          published: "2026-06-01",
          publishedOnline: "2026-06-01",
          publishedPrint: "2026-06-16",
          received: "2026-04-04",
          accepted: "2026-05-22",
        },
        authorList: [
          { name: "Ada Lovelace", given: "Ada", family: "Lovelace", orcid: "0000-0001-0000-0000" },
          { name: "Alan Turing", given: "Alan", family: "Turing", orcid: null },
        ],
        pdf: "https://example.invalid/doi/pdf/10.0000/fixture",
        software: {
          doi: FIXTURE_DS_DOI,
          url: "https://doi.org/10.0000/dataset",
          resourceType: "Dataset",
          version: "2.0",
          registeredTitle: "Fixture Dataset Title",
          conceptDoi: FIXTURE_CONCEPT_DOI,
          license: "CC BY 4.0",
          licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
        },
      },
    ],
    author: {
      zenodo: "https://doi.org/10.0000/dataset",
      zenodoDoi: FIXTURE_DS_DOI,
      zenodoType: "Dataset",
    },
  };
}

/* ---------------------------------------------------------------------------
 * 二、合成夹具：权威快照（**投影后**的字段形状，与线上抓回来的一致）
 * ------------------------------------------------------------------------- */

function baseSnapshot() {
  return {
    generated_at: "2026-01-01T00:00:00.000Z",
    records: [
      {
        id: `crossref:${FIXTURE_DOI}`,
        authority: "crossref",
        doi: FIXTURE_DOI,
        fields: {
          title: "Fixture Paper-Title",
          journal: "Fixture Journal",
          shortJournal: "Fix J",
          volume: "7",
          issue: "3",
          articleNumber: "e0007",
          pages: null,
          publisher: "Fixture Publisher",
          issnPrint: "1111-1111",
          issnElectronic: "2222-2222",
          issnAll: ["1111-1111", "2222-2222"],
          issnRolesKnown: true,
          published: "2026-06-01",
          publishedOnline: "2026-06-01",
          publishedPrint: "2026-06-16",
          received: "2026-04-04",
          accepted: "2026-05-22",
          authors: [
            { given: "Ada", family: "Lovelace", orcid: "https://orcid.org/0000-0001-0000-0000" },
            { given: "Alan", family: "Turing", orcid: null },
          ],
          pdf: "https://example.invalid/doi/pdf/10.0000/fixture",
        },
      },
      {
        id: `datacite:${FIXTURE_DS_DOI}`,
        authority: "datacite",
        doi: FIXTURE_DS_DOI,
        fields: {
          doi: FIXTURE_DS_DOI,
          resourceType: "Dataset",
          version: "2.0",
          registeredTitle: "Fixture Dataset Title",
          conceptDoi: FIXTURE_CONCEPT_DOI,
          license: "cc-by-4.0",
          licenseUrl: "https://creativecommons.org/licenses/by/4.0/legalcode",
        },
      },
    ],
  };
}

/* ---------------------------------------------------------------------------
 * 三、合成夹具：权威 API 的**原始**响应（在线模式用）
 * ------------------------------------------------------------------------- */

function crossrefRaw() {
  return {
    message: {
      DOI: FIXTURE_DOI,
      title: ["Fixture Paper-Title"],
      "container-title": ["Fixture Journal"],
      "short-container-title": ["Fix J"],
      volume: "7",
      issue: "3",
      articleNumber: undefined,
      "article-number": "e0007",
      page: null,
      publisher: "Fixture Publisher",
      ISSN: ["1111-1111", "2222-2222"],
      "issn-type": [
        { value: "1111-1111", type: "print" },
        { value: "2222-2222", type: "electronic" },
      ],
      published: { "date-parts": [[2026, 6, 1]] },
      "published-online": { "date-parts": [[2026, 6, 1]] },
      "published-print": { "date-parts": [[2026, 6, 16]] },
      assertion: [
        { name: "received", value: "2026-04-04" },
        { name: "accepted", value: "2026-05-22" },
      ],
      author: [
        { given: "Ada", family: "Lovelace", ORCID: "https://orcid.org/0000-0001-0000-0000" },
        { given: "Alan", family: "Turing" },
      ],
      link: [{ "content-type": "application/pdf", URL: "https://example.invalid/doi/pdf/10.0000/fixture" }],
    },
  };
}

function dataciteRaw() {
  return {
    data: {
      attributes: {
        doi: FIXTURE_DS_DOI,
        types: { resourceTypeGeneral: "Dataset" },
        version: "2.0",
        titles: [{ title: "Fixture Dataset Title" }],
        relatedIdentifiers: [
          { relationType: "IsVersionOf", relatedIdentifierType: "DOI", relatedIdentifier: FIXTURE_CONCEPT_DOI },
        ],
        rightsList: [
          {
            rights: "Creative Commons Attribution 4.0 International",
            rightsUri: "https://creativecommons.org/licenses/by/4.0/legalcode",
            rightsIdentifier: "cc-by-4.0",
          },
        ],
      },
    },
  };
}

/* ---------------------------------------------------------------------------
 * 四、造夹具 + 跑门禁副本
 * ------------------------------------------------------------------------- */

const PKG_OK = {
  name: "mh-citation-authority-fixture",
  private: true,
  scripts: {
    build: "npm run check:citation-authority && npm run build-site",
    "check:citation-authority": "node scripts/check-citation-authority.cjs",
  },
};

const PKG_UNWIRED = {
  name: "mh-citation-authority-fixture",
  private: true,
  scripts: {
    build: "npm run build-site",
    "check:citation-authority": "node scripts/check-citation-authority.cjs",
  },
};

let fixtureSeq = 0;
function makeFixture(opts) {
  const o = opts || {};
  const dir = path.join(tmp, `fixture-${++fixtureSeq}`);
  fs.mkdirSync(dir, { recursive: true });
  const site = o.site || baseSite();
  const snapshot = o.snapshot === undefined ? baseSnapshot() : o.snapshot;
  const pkg = o.pkg || PKG_OK;
  fs.writeFileSync(
    path.join(dir, "site.js"),
    "module.exports = " + JSON.stringify(site, null, 2) + ";\n",
    "utf8"
  );
  if (snapshot !== null) {
    const text = typeof snapshot === "string" ? snapshot : JSON.stringify(snapshot, null, 2);
    fs.writeFileSync(path.join(dir, "citation-authority.json"), text, "utf8");
  }
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2), "utf8");
  return dir;
}

function runGate(dir, env, args) {
  const res = spawnSync(process.execPath, [gateCopy, ...(args || [])], {
    env: {
      ...process.env,
      SITE_DATA_PATH: path.join(dir, "site.js"),
      AUTHORITY_PATH: path.join(dir, "citation-authority.json"),
      PKG_PATH: path.join(dir, "package.json"),
      ...(env || {}),
    },
    encoding: "utf8",
  });
  const out = `${res.stdout || ""}${res.stderr || ""}`;
  const seen = new Set();
  for (const code of ["CA1", "CA2", "CA3", "CA4", "CA5", "CA6", "CA7", "CA8", "CA9", "CA10"]) {
    if (out.includes(`✗ ${code} `)) seen.add(code);
  }
  return { code: res.status, out, seen };
}

/** 负对照用：把门禁副本里的判据开关改成 false。 */
function makeGateCopy(disable) {
  let src = fs.readFileSync(GATE, "utf8");
  for (const c of disable) {
    const re = new RegExp(`const ${c}_ON = process\\.env\\.${c}_ON !== "0";`);
    if (!re.test(src)) {
      console.error(`站内引文权威对账门禁自测失败：门禁里找不到判据开关 ${c}_ON —— 负对照无法进行。`);
      process.exit(1);
    }
    src = src.replace(re, `const ${c}_ON = false;`);
  }
  fs.writeFileSync(gateCopy, src, "utf8");
}

/* ---------------------------------------------------------------------------
 * 五、注入用的便捷函数
 * ------------------------------------------------------------------------- */

/** 深拷贝一份站内声明并就地改。 */
function mutateSite(fn) {
  const site = baseSite();
  fn(site);
  return site;
}

/** 深拷贝一份权威快照并就地改。 */
function mutateSnapshot(fn) {
  const snap = baseSnapshot();
  fn(snap);
  return snap;
}

/**
 * 造一份「权威 API 的原始响应」本地夹具（在线模式走 CA_AUTHORITY_FIXTURE）。
 * ⚠️ 刻意**不起本地 HTTP 服务器**：实测某些受限环境里子进程连不上父进程的
 *    127.0.0.1（会挂到超时）⇒ 那不是代码的错，但会让这一档变成「永远红的假红」。
 *    改成读本地文件后，在线那条代码路径（原始响应 → 投影 → 比对）照样被覆盖，
 *    而且完全确定、无网络。
 */
function makeAuthorityFixture(dir, opts) {
  const o = opts || {};
  const records = {};
  if (!o.dropCrossref) {
    records[`crossref:${FIXTURE_DOI}`] = o.crossref || crossrefRaw().message;
  }
  /* ⚠️ 存的是 **attributes**（不是 `.data`）—— 与门禁真实路径一致：
     门禁拿到 DataCite 响应后取的是 `d.data.attributes`，再投影。 */
  records[`datacite:${FIXTURE_DS_DOI}`] = o.datacite || dataciteRaw().data.attributes;
  const p = path.join(dir, "authority-fixture.json");
  fs.writeFileSync(p, JSON.stringify({ records }, null, 2), "utf8");
  return p;
}

function crossrefFields(snap) {
  return snap.records.find((r) => r.id === `crossref:${FIXTURE_DOI}`).fields;
}
function dataciteFields(snap) {
  return snap.records.find((r) => r.id === `datacite:${FIXTURE_DS_DOI}`).fields;
}

/* ---------------------------------------------------------------------------
 * 六、档位
 * ------------------------------------------------------------------------- */

const CASES = [
  {
    id: "CN0",
    name: "基线：站内声明与权威记录逐条一致",
    expect: "green",
    seen: [],
    run: () => {
      const dir = makeFixture({});
      return runGate(dir);
    },
  },
  {
    id: "CN1",
    name: "站内声明的 DOI 在权威快照里没有对应记录（这一条从来没被核过）",
    expect: "red",
    seen: ["CA1"],
    run: () => {
      const snap = mutateSnapshot((s) => {
        s.records = s.records.filter((r) => r.id !== `crossref:${FIXTURE_DOI}`);
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "CN2",
    name: "权威快照里有一条站内不再声明的孤儿记录",
    expect: "red",
    seen: ["CA1"],
    run: () => {
      const snap = mutateSnapshot((s) => {
        s.records.push({
          id: "crossref:10.0000/orphan",
          authority: "crossref",
          doi: "10.0000/orphan",
          fields: {},
        });
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "CN3",
    name: "站内题名与权威记录不一致",
    expect: "red",
    seen: ["CA2"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].title = "Fixture Paper Titel";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN4",
    name: "站内刊名缩写与权威记录不一致",
    expect: "red",
    seen: ["CA2"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].shortJournal = "Fix Journal";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN5",
    name: "站内卷号与权威记录不一致",
    expect: "red",
    seen: ["CA3"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].volume = "8";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN6",
    name: "站内期号与权威记录不一致",
    expect: "red",
    seen: ["CA3"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].issue = "4";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN7",
    name: "站内印刷版 ISSN 与权威记录不一致",
    expect: "red",
    seen: ["CA4"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].issn.print = "3333-3333";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN8",
    name: "站内出版方与权威记录不一致",
    expect: "red",
    seen: ["CA4"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].publisher = "Another Publisher";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN9",
    name: "站内出版日期与权威记录不一致",
    expect: "red",
    seen: ["CA5"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].dates.published = "2026-06-02";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN10",
    name: "站内印刷日期与权威记录不一致",
    expect: "red",
    seen: ["CA5"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].dates.publishedPrint = "2026-06-17";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN11",
    name: "站内月份与权威记录的 published 月份不一致",
    expect: "red",
    seen: ["CA5"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].month = 7;
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN12",
    name: "站内作者顺序与权威记录不一致",
    expect: "red",
    seen: ["CA6"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].authorList.reverse();
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN13",
    name: "站内作者的 ORCID 与权威记录不一致",
    expect: "red",
    seen: ["CA6"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].authorList[0].orcid = "0000-0002-1825-0097";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN14",
    name: "站内 VOR PDF 直链与权威记录不一致",
    expect: "red",
    seen: ["CA7"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].pdf = "https://example.invalid/doi/epdf/10.0000/fixture";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN15",
    name: "数据集登记类型与权威记录不一致",
    expect: "red",
    seen: ["CA8"],
    run: () => {
      /* ⚠️ 登记类型在站内是**两份副本**（author.zenodoType 与 software.resourceType）
         ⇒ 注入必须同时改两处，否则 CA9 也会红（那是**另一个事实**，红因不纯）。 */
      const site = mutateSite((s) => {
        s.publications[0].software.resourceType = "Software";
        s.author.zenodoType = "Software";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN16",
    name: "数据集概念 DOI 与权威记录不一致",
    expect: "red",
    seen: ["CA8"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].software.conceptDoi = "10.0000/other-concept";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN17",
    name: "数据集许可证与权威记录不一致",
    expect: "red",
    seen: ["CA8"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].software.license = "CC BY 3.0";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN18",
    name: "数据集 DOI 的两份副本不一致（author.zenodoDoi ↔ software.doi）",
    expect: "red",
    seen: ["CA9"],
    run: () => {
      const site = mutateSite((s) => {
        s.author.zenodoDoi = "10.0000/other-dataset";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "CN19",
    name: "门禁自己被从 build 链里摘掉",
    expect: "red",
    seen: ["CA10"],
    run: () => {
      const dir = makeFixture({ pkg: PKG_UNWIRED });
      return runGate(dir);
    },
  },
  {
    id: "CN20",
    name: "权威快照是空的（没有权威侧可比对）",
    expect: "red",
    seen: ["CA1", "CA10"],
    run: () => {
      const dir = makeFixture({ snapshot: { generated_at: "x", records: [] } });
      return runGate(dir);
    },
  },
  {
    id: "CN21",
    name: "权威快照文件损坏（不是合法 JSON）",
    expect: "red",
    seen: ["CA1", "CA10"],
    run: () => {
      const dir = makeFixture({ snapshot: "{ 这不是 JSON" });
      return runGate(dir);
    },
  },
  {
    id: "CN22",
    name: "假红对照：权威记录里的 Unicode 连字符（U+2010）与多余空白不得判红",
    expect: "green",
    seen: [],
    run: () => {
      const snap = mutateSnapshot((s) => {
        crossrefFields(s).title = "Fixture Paper‐Title";
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "CN23",
    name: "假红对照：SPDX 形态的许可证（cc-by-4.0）与站内写法（CC BY 4.0）不得判红",
    expect: "green",
    seen: [],
    run: () => {
      const snap = mutateSnapshot((s) => {
        dataciteFields(s).license = "CC-BY-4.0";
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "CN24",
    name: "假红对照：带 /legalcode 的许可证 URL 与站内写法不得判红",
    expect: "green",
    seen: [],
    run: () => {
      const snap = mutateSnapshot((s) => {
        dataciteFields(s).licenseUrl = "https://creativecommons.org/licenses/by/4.0";
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "CN25",
    name: "假红对照：权威记录里 ORCID 带 URL 前缀、站内是裸标识 ⇒ 不得判红",
    expect: "green",
    seen: [],
    run: () => {
      const snap = mutateSnapshot((s) => {
        crossrefFields(s).authors[0].orcid = "0000-0001-0000-0000";
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  /* ---------- 在线模式（本地假服务器） ---------- */
  {
    id: "CN25b",
    name: "假红对照：DOI 的大小写不同（DOI 解析大小写不敏感）不得判红",
    expect: "green",
    seen: [],
    run: () => {
      const snap = mutateSnapshot((s) => {
        dataciteFields(s).doi = FIXTURE_DS_DOI.toUpperCase();
      });
      const site = mutateSite((s) => {
        s.publications[0].software.doi = FIXTURE_DS_DOI.toUpperCase();
        s.author.zenodoDoi = FIXTURE_DS_DOI.toUpperCase();
      });
      const dir = makeFixture({ site, snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "CN26",
    name: "在线模式：权威 API 的原始响应与站内声明一致 ⇒ 判绿",
    expect: "green",
    seen: [],
    run: () => {
      const dir = makeFixture({});
      const fx = makeAuthorityFixture(dir, {});
      return runGate(dir, { CA_AUTHORITY_FIXTURE: fx }, ["--online"]);
    },
  },
  {
    id: "CN27",
    name: "在线模式：权威 API 的原始响应里题名与站内声明不一致 ⇒ 判红",
    expect: "red",
    seen: ["CA2"],
    run: () => {
      const cr = crossrefRaw();
      cr.message.title = ["Something Else Entirely"];
      const dir = makeFixture({});
      const fx = makeAuthorityFixture(dir, { crossref: cr.message });
      return runGate(dir, { CA_AUTHORITY_FIXTURE: fx }, ["--online"]);
    },
  },
  {
    id: "CN28",
    name: "在线模式：权威记录取不到 ⇒ 判红且红因归属 CA1（不是「没问题」）",
    expect: "red",
    seen: ["CA1"],
    run: () => {
      const dir = makeFixture({});
      const fx = makeAuthorityFixture(dir, { dropCrossref: true });
      return runGate(dir, { CA_AUTHORITY_FIXTURE: fx }, ["--online"]);
    },
  },
  /* ---------- 判据级负对照 ---------- */
  {
    id: "NCN1",
    name: "负对照：卸掉 CA1 判据 ⇒ CN2 那份孤儿记录注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA1"],
    run: () => {
      const snap = mutateSnapshot((s) => {
        s.records.push({
          id: "crossref:10.0000/orphan",
          authority: "crossref",
          doi: "10.0000/orphan",
          fields: {},
        });
      });
      const dir = makeFixture({ snapshot: snap });
      return runGate(dir);
    },
  },
  {
    id: "NCN2",
    name: "负对照：卸掉 CA2 判据 ⇒ CN3 那份题名注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA2"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].title = "Fixture Paper Titel";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN3",
    name: "负对照：卸掉 CA3 判据 ⇒ CN5 那份卷号注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA3"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].volume = "8";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN4",
    name: "负对照：卸掉 CA4 判据 ⇒ CN7 那份 ISSN 注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA4"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].issn.print = "3333-3333";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN5",
    name: "负对照：卸掉 CA5 判据 ⇒ CN9 那份日期注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA5"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].dates.published = "2026-06-02";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN6",
    name: "负对照：卸掉 CA6 判据 ⇒ CN12 那份作者顺序注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA6"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].authorList.reverse();
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN7",
    name: "负对照：卸掉 CA7 判据 ⇒ CN14 那份 PDF 直链注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA7"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].pdf = "https://example.invalid/doi/epdf/10.0000/fixture";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN8",
    name: "负对照：卸掉 CA8 判据 ⇒ CN15 那份登记类型注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA8"],
    run: () => {
      const site = mutateSite((s) => {
        s.publications[0].software.resourceType = "Software";
        s.author.zenodoType = "Software";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN9",
    name: "负对照：卸掉 CA9 判据 ⇒ CN18 那份两份副本注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA9"],
    run: () => {
      const site = mutateSite((s) => {
        s.author.zenodoDoi = "10.0000/other-dataset";
      });
      const dir = makeFixture({ site });
      return runGate(dir);
    },
  },
  {
    id: "NCN10",
    name: "负对照：卸掉 CA10 判据 ⇒ CN19 那份「门禁被摘掉」注入转绿",
    expect: "green",
    seen: [],
    disable: ["CA10"],
    run: () => {
      const dir = makeFixture({ pkg: PKG_UNWIRED });
      return runGate(dir);
    },
  },
];

/* ---------------------------------------------------------------------------
 * 七、跑档
 * ------------------------------------------------------------------------- */

async function main() {
  let failed = 0;
  const lines = [];

  for (const c of CASES) {
    /* 每档都从**门禁原件**重新复制一份，避免上一档的副本改动串味 */
    fs.copyFileSync(GATE, gateCopy);
    if (c.disable) makeGateCopy(c.disable);
    const r = c.run();
    const wantRed = c.expect === "red";
    const okCode = wantRed ? r.code === 1 : r.code === 0;
    const okSeen =
      c.seen.every((s) => r.seen.has(s)) && [...r.seen].every((s) => c.seen.includes(s));

    if (!okCode) {
      failed++;
      lines.push(`✗ ${c.id} ${c.name}：期望 exit ${wantRed ? 1 : 0}，实得 ${r.code}`);
    }
    if (!okSeen) {
      failed++;
      lines.push(
        `✗ ${c.id} ${c.name}：红因归属不纯 —— 期望只出现 [${c.seen.join(",")}]，实得 [${[...r.seen].join(",")}]`
      );
    }
    if (okCode && okSeen) {
      lines.push(`✓ ${c.id} ${c.name} → ${c.expect}`);
    }
    if (wantRed && !r.out.includes(`✗ ${c.seen[0]} `)) {
      failed++;
      lines.push(`✗ ${c.id} ${c.name}：失败条目里没有点名 ${c.seen[0]}`);
    }
  }

  /* ---------- 覆盖度自证：CA1–CA10 每条都至少有一档能证明它会变红 ---------- */
  const covered = new Set();
  for (const c of CASES) {
    if (c.expect === "red") for (const s of c.seen) covered.add(s);
  }
  for (const code of ["CA1", "CA2", "CA3", "CA4", "CA5", "CA6", "CA7", "CA8", "CA9", "CA10"]) {
    if (!covered.has(code)) {
      failed++;
      lines.push(`✗ 覆盖度自证失败：${code} 没有任何一档能证明它会变红`);
    }
  }

  /* ---------- 收尾自证：仓库里的门禁原件一个字节都没变 ---------- */
  const afterGate = crypto.createHash("sha256").update(fs.readFileSync(GATE)).digest("hex");
  if (beforeGate !== afterGate) {
    failed++;
    lines.push("✗ 自证失败：门禁原件被自测改动了 —— 注入必须只打在副本上。");
  }

  fs.rmSync(tmp, { recursive: true, force: true });

  console.log(lines.join("\n"));
  console.log("");

  if (failed) {
    console.error(`站内引文权威对账门禁自测未通过：${failed} 项失败（${CASES.length} 档 + 覆盖度自证）。`);
    process.exit(1);
  }

  console.log(
    `✓ 站内引文权威对账门禁自测全部通过：${CASES.length} 档（` +
      `${CASES.filter((c) => c.expect === "red").length} 档判红 + ` +
      `${CASES.filter((c) => c.expect === "green").length} 档判绿，含 10 档判据级负对照）` +
      `；CA1–CA10 每条都有覆盖；仓库里的门禁原件一个字节都没变。`
  );
}

main().catch((e) => {
  console.error("站内引文权威对账门禁自测未通过：");
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
