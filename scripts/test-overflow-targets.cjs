#!/usr/bin/env node
/**
 * 窄屏溢出门禁的**触点尺寸判据自测**（注入矩阵）—— 证明 TS1–TS4 每一条都**能变红**。
 *
 * 为什么要有这个自测（缺陷清单 D23 的配套）：
 *   这道门禁的触点判据是本仓**第一条**看"能不能点得中"的判据，
 *   而它判的东西很容易**整条失效而不露痕迹**：
 *   选择器写错、豁免判据写得太宽（于是什么都放过去）、
 *   或者判定那段被改成了恒不违规 —— 这三种情况都会让门禁**一直绿**，
 *   而"绿"读起来完全像在工作。触点尺寸恰恰是**最该有牙齿**的判据：
 *   它守的是读者在手机上点不点得中。
 *   ⇒ 「这条判据结构上能不能触发」必须**被证明**，不能靠人记得。
 *
 * 做法：造几个**夹具页面**，用 SITE_DIR 把门禁指向夹具目录，
 *   逐档断言门禁的红绿与红因内容。
 *   ⚠️ 负对照**只在副本上注入**（把门禁复制到临时目录再改）——
 *     全程**不动仓库里的任何文件**；最后按 SHA-256 校验门禁原件没被动过。
 *
 * 六档：
 *   T0 基线（达标 / spacing / 行内 / 独占一行 四种形态）→ 必须**全绿**（不许误报）
 *   T1 过小（13px 且换行处紧邻）→ 必须**判红**，且红因要**点名**选择器与实测尺寸
 *   T2 红因单一 → T1 那档的红因里**不许**混进横向溢出 / 正文列的红因
 *   T3 负对照（判定被卸掉）→ 门禁副本里的判定换成"恒不违规" ⇒ T1 那档转绿
 *      ⇒ 自测的「T1 必须红」断言当场失败 ⇒ 自测 exit 1 ⇒ 证明这条判据有牙齿
 *   T4 负对照（目标收集被卸掉）→ 门禁副本量不到任何触点 ⇒ 必须因 **TS1 自证**判红
 *   T5 真身校验 → 门禁原件按 SHA-256 校验没被动过（注入全程只在副本上做）
 *   T6 浏览器层失败的自证（缺陷 D135）→ 主动注入一次**真实的**浏览器层失败，
 *      确认它被认成「**这一档不成立**」而不是「红因不对」（即假红）
 *
 * ⚠️ 缺陷 D135：浏览器层失败时**不许报成「红因不对」**（缺陷清单 D135）
 *   这份自测跑的是**合成夹具**（自己的 CSS，不读真实站点），
 *   而门禁的浏览器层一旦失败，那一次跑出来的红因里**一条都不带目标判据**
 *   ⇒ 照旧判就会报出一堆**误导性**的红（读起来像「触点判据坏了」）。
 *   ⇒ 因此每一档在判红绿之前先看**门禁的红因里有没有「浏览器层」那一条**：
 *     有 ⇒ 这一档**跳过（skip）**，并明写「浏览器层失败，本档不成立」。
 *   ⇒ 跳过的档位**照样按「·」把该档的每个断言都打出来** ——
 *     档位号的出现次数必须与静态清单（scripts/lib/selftest-slots.cjs）一致，
 *     否则包装器会判「少跑了一档」⇒ 那正好是本缺陷要消灭的那种假红。
 *
 * 用法：node scripts/test-overflow-targets.cjs
 *   （已接进 npm run build，见 package.json 的 check:overflow-targets-selftest）
 */
const { spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { judgeGateRun } = require("./lib/browser-layer.cjs");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(__dirname, "check-overflow.cjs");

let failures = 0;
let skipped = 0;
function ok(label, detail) {
  console.log(`  ✓ ${label}${detail ? `  ${detail}` : ""}`);
}
function bad(label, detail) {
  failures++;
  console.log(`  ✗ ${label}${detail ? `  ${detail}` : ""}`);
}
function assert(cond, label, detail) {
  cond ? ok(label, detail) : bad(label, detail);
}
/**
 * 跳过一行（**不**算红）。
 *
 * 为什么用「·」而不是「✓」：「✓」在别的自测里表示"这条断言过了"，
 * 而跳过恰恰是**没有结论** ⇒ 冒充「✓」就是发一张假证书。
 * 「·」是包装器认得的第三种行首标记（scripts/run-selftest.cjs 的 MARK），
 * 它**只表示"这里有一档"**，不表示绿也不表示红。
 */
function skipTier(label, detail) {
  skipped++;
  console.log(`  · ${label}${detail ? `  ${detail}` : ""}`);
}

/**
 * 裁决一档（**纯函数**：不打印、不改计数）⇒ 可以被 T6 那种"自证档"直接拿来断言。
 *
 * @param {{code:number,out:string}} run        门禁那一次的跑
 * @param {Array<{label:string,check:Function}>} checks 这一档的各个断言
 * @returns {{verdict:"skip"|"assert",reason:string|null,results:Array,failures:Array}}
 */
function judgeTier(run, checks) {
  const v = judgeGateRun(run);
  if (v.kind === "skip") {
    return {
      verdict: "skip",
      reason: v.reason,
      results: checks.map((c) => ({ label: c.label, ok: null, detail: "" })),
      failures: [],
    };
  }
  const results = checks.map((c) => {
    const [cond, detail] = c.check(v);
    return { label: c.label, ok: !!cond, detail: detail || "" };
  });
  return {
    verdict: "assert",
    reason: null,
    results,
    failures: results.filter((r) => r.ok === false),
  };
}

/**
 * 报一档：先裁决，再按裁决结果打印。
 *
 * · 浏览器层失败 ⇒ **跳过**：该档的每个断言都按「·」打出来（保持档位号出现次数），
 *   并且**一条红都不报** —— 这是缺陷 D135 要消灭的那种假红。
 * · 否则 ⇒ 逐条判绿 / 判红。
 */
function reportTier(id, run, checks) {
  const r = judgeTier(run, checks);
  if (r.verdict === "skip") {
    for (const c of checks) {
      skipTier(`${id} ${c.label}`, `—— 跳过：浏览器层失败（${r.reason}），本档不成立（测量没做成，不是判据坏了）`);
    }
    return r;
  }
  for (const res of r.results) {
    assert(res.ok, `${id} ${res.label}`, res.detail);
  }
  return r;
}

if (!fs.existsSync(GATE)) {
  console.error(`触点尺寸自测失败：找不到门禁 ${GATE}`);
  process.exit(1);
}

/** 门禁原件的指纹（负对照全程只在副本上注入，最后要拿它校验原件没被动过）。 */
const gateDigest = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const GATE_SHA_BEFORE = gateDigest(GATE);

/* ---------- 夹具页面 ---------- */

const VIEWPORT_META = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';

/**
 * ⚠️ 必须带 viewport meta —— mobile 模拟下没有它，布局视口会退回 980px，
 *    那么"请求 360px、量到 980px"就是**量错了宽度**（门禁会判红，那是对的）。
 *
 * ⚠️ `<main id="main">` + 一条指向它的**行内**跳转链接是**必需的**，不是装饰：
 *    窄屏溢出门禁的 AN2 要求「每一页每一档都至少量到一个滚动定位目标」，
 *    而滚动定位目标 = 站内锚点链接指到的元素。没有这条链接 ⇒ 量到 0 个目标
 *    ⇒ AN2 自证判红 ⇒ 这份自测会因**与它本该测的东西无关**的原因而红。
 *    （与 M5 档当年踩的 TS1 空跑坑同族：**夹具不像真页面**。）
 *    这条链接放在**句子里** ⇒ 走行内例外，不会给触点判据 TS1 添乱。
 */
function page(title, body, css) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${VIEWPORT_META}
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<main id="main">
<h1>${title}</h1>
<p>Skip to <a href="#main">the main content</a> of this fixture page.</p>
${body}
</main>
</body>
</html>
`;
}

/** 小链接的公共样式：13px 高 —— 就是 D23 坏掉的形态。 */
const SMALL = `.t-small { display: inline-flex; height: 13px; width: 48px; }`;

/** ① 达标：独立目标，渲染尺寸 24×24 ⇒ WCAG 直接过关。 */
const F_OK = page(
  "Target selftest — meets the minimum",
  `<p><a class="t-ok" href="#ok">Paper</a></p>`,
  `.t-ok { display: inline-flex; min-height: 24px; min-width: 24px; }`
);

/**
 * ② spacing 例外：同样 13px 高，但彼此离得开（中间 40px）
 * ⇒ 24px 圆不与任何目标相交 ⇒ **必须判绿**（不许误报）。
 */
const F_SPACING = page(
  "Target selftest — undersized but well spaced",
  `<div class="row"><a class="t-small" href="#a">Paper</a><a class="t-small" href="#b">Data</a></div>`,
  `.row { display: flex; gap: 40px; }\n${SMALL}`
);

/**
 * ③ 行内例外：13px 高的链接**在句子里**（同一行里还有非目标文字）
 * ⇒ 尺寸受非目标文字的行高约束 ⇒ **必须判绿**（不许误报）。
 */
const F_INLINE = page(
  "Target selftest — inline inside a sentence",
  `<p>Ordinary prose that runs on for a while before the <a class="t-small" href="#c">tiny link</a> and then carries on afterwards.</p>`,
  `.t-small { font-size: 12px; }`
);

/**
 * ④ 独占一行：13px 高的链接**旁边没有别的字**
 * ⇒ 行内例外**不成立**（尺寸没受任何非目标文字约束）
 * ⇒ 只能靠 spacing 例外过关 —— 而它周围确实没有别的目标 ⇒ **必须判绿**。
 *    这一档钉住的是「行内例外不许被放宽成『只要是 inline 就放过』」。
 */
const F_ALONE = page(
  "Target selftest — alone on its line",
  `<p><a class="t-small" href="#d">alone</a></p>`,
  `.t-small { font-size: 12px; }`
);

/**
 * ⑤ 过小（缺陷形态）：容器 130px 宽 ⇒ 每行放得下两个、第三个换行；
 *    行间距 4px ⇒ 上下两行的行心距只有 17px
 * ⇒ 24px 圆**互相相交** ⇒ spacing 例外不成立、尺寸又不达标 ⇒ **必须判红**。
 */
const F_SMALL = page(
  "Target selftest — undersized and packed",
  `<div class="row">
     <a class="t-small" href="#e">Paper</a>
     <a class="t-small" href="#f">Data</a>
     <a class="t-small" href="#g">Figure</a>
     <a class="t-small" href="#h">Code</a>
   </div>`,
  `.row { display: flex; flex-wrap: wrap; gap: 4px 24px; width: 130px; }\n${SMALL}`
);

/* ---------- 跑门禁 ---------- */

/**
 * 跑门禁（可以是副本）。SITE_DIR 指向夹具目录；
 * 副本放在临时目录里 —— 门禁自己的默认产物路径用 __dirname 推算，
 * 但我们**总是**显式给 SITE_DIR，所以副本照跑不误。
 */
function runGate(gatePath, siteDir, extraArgs) {
  const r = spawnSync(process.execPath, [gatePath, ...(extraArgs || [])], {
    cwd: ROOT,
    env: { ...process.env, SITE_DIR: siteDir },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return { code: r.status, out: `${r.stdout || ""}\n${r.stderr || ""}` };
}

/** 从门禁输出里抽出「触点」相关的红因，以及**别的**红因（用于 T2）。 */
function parseGateOutput(out) {
  const targetReasons = out
    .split("\n")
    .filter((l) => /^\s*触点过小：/.test(l) || /^\s+·\s+\d+px\s+\S+/.test(l));
  const otherReasons = out
    .split("\n")
    .filter(
      (l) =>
        /✗\s*横向可拖/.test(l) ||
        /正文被挤成窄带/.test(l) ||
        /正文列太窄/.test(l) ||
        /正文列选择器没命中/.test(l) ||
        /处「正文列选择器没命中」/.test(l)
    );
  const summary = out.match(/量到触点\s*\d+\s*个[^）]*）/);
  return { targetReasons, otherReasons, summary: summary ? summary[0] : "" };
}

/* ---------- 主流程 ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-overflow-targets-selftest-"));
try {
  const passDir = path.join(tmp, "pass");
  const failDir = path.join(tmp, "fail");
  fs.mkdirSync(passDir);
  fs.mkdirSync(failDir);
  fs.writeFileSync(path.join(passDir, "f_ok.html"), F_OK);
  fs.writeFileSync(path.join(passDir, "f_spacing.html"), F_SPACING);
  fs.writeFileSync(path.join(passDir, "f_inline.html"), F_INLINE);
  fs.writeFileSync(path.join(passDir, "f_alone.html"), F_ALONE);
  fs.writeFileSync(path.join(failDir, "f_small.html"), F_SMALL);

  /* T0：四种形态都该绿 —— 判据不许误报 */
  const pass = runGate(GATE, passDir, ["--width", "360"]);
  reportTier("T0", pass, [
    {
      label: "四种形态（达标 / spacing / 行内 / 独占一行）都判绿",
      check: (v) => [
        v.code === 0,
        `exit=${v.code}${v.code === 0 ? "" : ` —— ${v.out.split("\n").slice(-6).join(" | ")}`}`,
      ],
    },
    {
      /* D135 验收条件 ③：这份自测**不读真实站点** ——
         门禁每次跑都被指向临时夹具目录 ⇒ 「本轮改动影响了它」这个解释
         在结构上就不可能（合成夹具 ⇒ 与真实站点无关）。 */
      label: "门禁被指向**临时夹具目录**（合成夹具，不读真实站点）",
      check: () => [
        passDir.startsWith(tmp) && failDir.startsWith(tmp),
        `pass=${passDir.startsWith(tmp)} fail=${failDir.startsWith(tmp)}`,
      ],
    },
  ]);

  /* T1：缺陷形态必须判红，且红因要点名 */
  const fail = runGate(GATE, failDir, ["--width", "360"]);
  reportTier("T1", fail, [
    {
      label: "过小且换行处紧邻 ⇒ 判红",
      check: (v) => [v.code === 1, `exit=${v.code}`],
    },
    {
      label: "红因里点名了触点判据",
      check: (v) => {
        const fp = parseGateOutput(v.out);
        return [fp.targetReasons.length > 0, `${fp.targetReasons.length} 条`];
      },
    },
    {
      label: "红因点名了出问题的选择器",
      check: (v) => {
        const fp = parseGateOutput(v.out);
        return [
          fp.targetReasons.some((l) => l.includes("t-small")),
          fp.targetReasons[0] ? fp.targetReasons[0].trim().slice(0, 60) : "（无）",
        ];
      },
    },
    {
      label: "红因报出了实测尺寸（13px）",
      check: (v) => {
        const fp = parseGateOutput(v.out);
        return [
          fp.targetReasons.some((l) => /13/.test(l)),
          fp.targetReasons[0] ? fp.targetReasons[0].trim().slice(0, 80) : "（无）",
        ];
      },
    },
  ]);

  /* T2：红因单一 —— 不许混进别的判据 */
  reportTier("T2", fail, [
    {
      label: "红因里没有混进横向溢出 / 正文列的问题",
      check: (v) => {
        const fp = parseGateOutput(v.out);
        return [
          fp.otherReasons.length === 0,
          fp.otherReasons.length ? fp.otherReasons.join(" | ").slice(0, 120) : "只有触点这一条",
        ];
      },
    },
  ]);

  /* T3：负对照 —— 把判定换成"恒不违规"，缺陷形态必须转绿（否则 T1 的红是假的） */
  const mutGate = path.join(tmp, "gate-mutated.cjs");
  const gateSrc = fs.readFileSync(GATE, "utf8");
  const NEEDLE = "const tEval = evaluateTargets(targets);";
  if (!gateSrc.includes(NEEDLE)) {
    bad("T3 负对照的前提成立（门禁里找得到判定那一行）", `没找到「${NEEDLE}」`);
  } else {
    fs.writeFileSync(
      mutGate,
      gateSrc.replace(
        NEEDLE,
        "const tEval = { violations: [], exemptInline: 0, undersized: 0 }; // 自测注入：判定被卸掉"
      )
    );
    const mut = runGate(mutGate, failDir, ["--width", "360"]);
    reportTier("T3", mut, [
      {
        label: "判定被卸掉后缺陷形态转绿（⇒ T1 那次判红确实是这条判据判的）",
        check: (v) => [v.code === 0, `exit=${v.code}`],
      },
    ]);
  }

  /* T4：负对照 —— 把目标收集卸掉，门禁必须因 TS1 自证判红 */
  const mutGate2 = path.join(tmp, "gate-mutated2.cjs");
  const NEEDLE2 = "for (const el of document.querySelectorAll(TARGET_SELECTOR)) {";
  if (!gateSrc.includes(NEEDLE2)) {
    bad("T4 负对照的前提成立（门禁里找得到目标收集那一行）", `没找到「${NEEDLE2}」`);
  } else {
    fs.writeFileSync(
      mutGate2,
      gateSrc.replace(NEEDLE2, "for (const el of []) { // 自测注入：目标收集被卸掉")
    );
    const mut2 = runGate(mutGate2, passDir, ["--width", "360"]);
    reportTier("T4", mut2, [
      {
        label: "目标收集被卸掉后门禁因 TS1 自证判红（防判据空跑）",
        check: (v) => [v.code === 1 && /TS1/.test(v.out), `exit=${v.code}`],
      },
    ]);
  }

  /* T5：门禁原件没被动过 */
  const GATE_SHA_AFTER = gateDigest(GATE);
  assert(
    GATE_SHA_AFTER === GATE_SHA_BEFORE,
    "T5 门禁原件按 SHA-256 校验没被动过（注入全程只在副本上）",
    `${GATE_SHA_BEFORE.slice(0, 12)}…`
  );

  /* T6：浏览器层失败的自证（缺陷 D135 的验收条件 ④）
     主动注入一次**真实的**浏览器层失败 ⇒ 确认它被认成「这一档不成立」
     而不是「红因不对」（后者就是那份假红）。
     ⚠️ 注入点在 Chrome 查找**之后**、门禁自己的「找不到浏览器」分支**之前** ——
        这样无论这台机器上有没有 Chrome，注入的那一次都会走 **BR3** 那条路。 */
  const injGate = path.join(tmp, "gate-browserlayer.cjs");
  const NEEDLE_BL = "  const found = findChrome();";
  if (!gateSrc.includes(NEEDLE_BL)) {
    bad("T6 负对照的前提成立（门禁里找得到浏览器查找那一行）", `没找到「${NEEDLE_BL}」`);
  } else {
    fs.writeFileSync(
      injGate,
      gateSrc.replace(
        NEEDLE_BL,
        NEEDLE_BL +
          '\n  throw new BrowserLayerError("自测注入：浏览器层失败", "自测注入：证明浏览器层失败被认成 skip");'
      )
    );
    const inj = runGate(injGate, failDir, ["--width", "360"]);
    /* 用**纯函数**裁决（judgeTier 不打印、不改计数）⇒ 这一档本身就是对裁决逻辑的自证。 */
    const judged = judgeTier(inj, [{ label: "（注入档）浏览器层失败时本档不成立", check: () => [true, ""] }]);
    assert(
      inj.code === 1 && /BR3\s*浏览器层/.test(inj.out),
      "T6 注入的浏览器层失败被门禁以 BR3 专属红因报出（exit=1）",
      `exit=${inj.code}`
    );
    assert(
      judged.verdict === "skip",
      "T6 浏览器层失败被裁决成「这一档不成立（skip）」而不是「红因不对」",
      `verdict=${judged.verdict}`
    );
    assert(
      judged.failures.length === 0 && judged.results.every((r) => r.ok === null),
      "T6 浏览器层失败**不产生任何红因**（失败方式可读：不是判据坏了，是测量没做成）",
      `红因 ${judged.failures.length} 条`
    );
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n✗ 触点尺寸自测未通过：${failures} 项红。\n`);
  process.exit(1);
}
console.log(
  "\n✓ 触点尺寸自测通过：TS1–TS4 每条都证明了能变红。" +
    (skipped ? `（本次有 ${skipped} 条断言因浏览器层失败被跳过 ⇒ 本次**没有关于这些判据的任何结论**。）` : "")
);
process.exit(0);
