#!/usr/bin/env node
/**
 * 发布落点门禁的**自测** —— 四件套。
 *
 * 这道门禁判的是「文档发布命令 ↔ 本地 git 远端配置 ↔ 文档声明」三者的一致性，
 * 而「注入没生效」「改的是副本还是原件」「门禁自己被卸掉了」恰恰是最容易发生、
 * 也最不容易看出来的失败模式。所以自测必须回答四件事：
 *
 *   一、红因归属表 —— 门禁的**每处** fail() 调用逐条登记判据号与**唯一文案片段**。
 *   二、归属纯净 —— 运行时的每一条红因必须**恰好**被一条归属认领；
 *      判据集合必须**恰为**期望值（多一条、少一条都算失败）。
 *   三、覆盖度自证 —— 门禁的 fail() 调用点与归属表**双向**对齐；
 *      门禁解析出的判据集合与静态清单一致；每条红因、每条判据都至少一档判红。
 *   四、判据级负对照 —— 在门禁**副本**里把某条判据卸掉
 *      （给它那一条 fail() 调用同行加 `if (false) ` 前缀，**行数不变**），
 *      对应夹具必须转绿 ⇒ 证明那条红确实是它判出来的，而不是别的判据顺带报出来的。
 *   五、防「自证闭环」—— 把门禁副本里的**基线表**也降级（模拟「有人同时改了
 *      工作流与基线表」），底线表仍必须判红 ⇒ 证明 DP7 的底线表不是摆设。
 *
 * 注入全程只在 /tmp 副本上做；仓库里的文件一个字节都不动（末尾有 sha256 自证）。
 *
 * 用法：node scripts/test-deploy-target.cjs
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GATE = path.join(__dirname, "check-deploy-target.cjs");

/* ========== 一、红因归属表：判据 → 唯一文案片段 ========== */

const CAUSES = [
  { id: "DP1", crit: "DP1", frag: "发布命令里的远端" },
  { id: "DP2", crit: "DP2", frag: "与文档声明的发布仓库对不上" },
  { id: "DP3a", crit: "DP3", frag: "分支不在部署工作流的触发分支里" },
  { id: "DP3b", crit: "DP3", frag: "读不到部署工作流的触发分支" },
  { id: "DP4a", crit: "DP4", frag: "一条发布命令都没检出" },
  { id: "DP4b", crit: "DP4", frag: "一个远端都没检出" },
  { id: "DP4c", crit: "DP4", frag: "一处发布仓库声明都没检出" },
  { id: "DP4d", crit: "DP4", frag: "要扫的活文档不在" },
  { id: "DP5a", crit: "DP5", frag: "没有钉到 commit SHA" },
  { id: "DP5b", crit: "DP5", frag: "一个 action 引用都没检出" },
  { id: "DP6a", crit: "DP6", frag: "顶层给了写权限" },
  { id: "DP6b", crit: "DP6", frag: "顶层没有 permissions 声明" },
  { id: "DP6c", crit: "DP6", frag: "顶层 permissions 的写法读不懂" },
  { id: "DP7a", crit: "DP7", frag: "运行时低于 node24 底线" },
  { id: "DP7b", crit: "DP7", frag: "判不出 node24 运行时" },
  { id: "DP7c", crit: "DP7", frag: "钉的 SHA 与基线表不一致" },
  { id: "DP7d", crit: "DP7", frag: "行尾注释里的版本与基线表不一致" },
  { id: "DP8a", crit: "DP8", frag: "没有 concurrency 段" },
  { id: "DP8b", crit: "DP8", frag: "cancel-in-progress 不是 false" },
  { id: "DP9a", crit: "DP9", frag: "没有声明 timeout-minutes" },
  { id: "DP9b", crit: "DP9", frag: "读不到任何 job" },
  { id: "DP9c", crit: "DP9", frag: "timeout-minutes 的值读不出来" },
  { id: "DP9d", crit: "DP9", frag: "timeout-minutes 超过上限" },
  { id: "DP10", crit: "DP10", frag: "CI 的依赖安装方式不对" },
  { id: "DP11", crit: "DP11", frag: "CI 的取包来源不对" },
  { id: "DP12a", crit: "DP12", frag: "缺少 dependabot 配置文件" },
  { id: "DP12b", crit: "DP12", frag: "缺少 version: 2" },
  { id: "DP12c", crit: "DP12", frag: "没有同时覆盖 github-actions 与 npm" },
  { id: "DP12d", crit: "DP12", frag: "没有 schedule" },
  { id: "DP12e", crit: "DP12", frag: "的 directory 不是 /" },
  { id: "DP13a", crit: "DP13", frag: "第三方依赖出现在" },
  { id: "DP13b", crit: "DP13", frag: "无法静态判定它是不是第三方依赖" },
  { id: "DP14a", crit: "DP14", frag: "没有按构建标记放行的等待步骤" },
  { id: "DP14b", crit: "DP14", frag: "等待步骤的收尾不是失败退出" },
  { id: "DP14c", crit: "DP14", frag: "排在核查步骤" },
  { id: "DP14d", crit: "DP14", frag: "没有跑线上核查" },
  { id: "DP14e", crit: "DP14", frag: "没有成功出口" },
  { id: "DP14f", crit: "DP14", frag: "带了一个 if: 条件" },
  { id: "DP14g", crit: "DP14", frag: "带了一个 continue-on-error" },
  { id: "DP15a", crit: "DP15", frag: "属于危险事件类型" },
  { id: "DP15b", crit: "DP15", frag: "不在允许的事件类型里" },
  { id: "DP15c", crit: "DP15", frag: "的事件类型一个都没解析出来" },
  { id: "DP16a", crit: "DP16", frag: "不是执行部署的那个 job" },
  { id: "DP16b", crit: "DP16", frag: "拿了超出需要的写权限" },
  { id: "DP16c", crit: "DP16", frag: "job 级 permissions 的写法读不懂" },
  { id: "DP17a", crit: "DP17", frag: "把凭据留在了工作区" },
  { id: "DP17b", crit: "DP17", frag: "persist-credentials 的写法读不出来" },
  { id: "DP18a", crit: "DP18", frag: "needs 依赖链里没有执行部署的那个 job" },
  { id: "DP18b", crit: "DP18", frag: "needs 依赖链读不出来" },
  { id: "DP19a", crit: "DP19", frag: "兜不住 build 链的最坏耗时" },
  { id: "DP19b", crit: "DP19", frag: "数不出 build 链的段数" },
  { id: "DP20", crit: "DP20", frag: "等待预算没有按线上实测的 CDN TTL 现算" },
  { id: "DP21a", crit: "DP21", frag: "等待预算**没有上限**" },
  { id: "DP21b", crit: "DP21", frag: "比该 job 的上限还大" },
  { id: "DP22a", crit: "DP22", frag: "**没有**清理 macOS 资源叉" },
  { id: "DP22b", crit: "DP22", frag: "把**失败吞掉**了" },
  { id: "DP22c", crit: "DP22", frag: "排在**上传之后**" },
  { id: "DP23a", crit: "DP23", frag: "没有「产物里还剩几个" },
];
/** 静态判据清单（门禁里应当且仅应当有这些判据）。 */
const CRITERIA = [
  "DP1", "DP2", "DP3", "DP4", "DP5", "DP6", "DP7", "DP8", "DP9", "DP10", "DP11",
  "DP12", "DP13", "DP14", "DP15", "DP16", "DP17", "DP18", "DP19", "DP20", "DP21",
  "DP22", "DP23",
];

/* ========== 工具 ========== */

/** 扫出源码里所有 fail() 调用点（单行/多行、模板字面量/引号都吃）。 */
const FAIL_RE = /(?<![.\w$])fail\s*\(\s*(?:`([^`]*)`|"([^"]*)"|'([^']*)')/g;
function scanFailCalls(src) {
  const out = [];
  for (const m of src.matchAll(FAIL_RE)) {
    const literal = m[1] ?? m[2] ?? m[3] ?? "";
    out.push({
      index: m.index,
      literal,
      crit: (literal.match(/^\s*(DP\d+)\b/) || [])[1] || "",
    });
  }
  return out;
}

/** 门禁输出里每条红因起头都是 "  ✗ "。 */
function causeHeads(out) {
  return out.split("\n").filter((l) => /^\s*✗\s/.test(l));
}

/** 归属：每条红因必须**恰好**被一条归属认领；返回判据集合。 */
function attribute(out) {
  const rows = causeHeads(out).map((line) => ({
    line,
    owners: CAUSES.filter((c) => line.includes(c.frag)),
  }));
  const impure = rows.find((r) => r.owners.length !== 1) || null;
  const crits = [
    ...new Set(rows.filter((r) => r.owners.length === 1).map((r) => r.owners[0].crit)),
  ].sort();
  return { rows, crits, impure };
}

function replaceOnce(text, from, to) {
  const n = text.split(from).length - 1;
  if (n !== 1) throw new Error(`注入锚点出现 ${n} 次（应恰好 1 次）：「${from.slice(0, 36)}…」`);
  return text.replace(from, to);
}

/* ========== 夹具 ========== */

/** 夹具里的「发布仓库声明」与「发布命令」。 */
const GOOD_URL = "git@github.com:oldsixxiaolv/oldsixxiaolv.github.io.git";
const OTHER_URL = "git@github.com:oldsixxiaolv/some-other-repo.git";
const PUBLISH_REPO = "oldsixxiaolv/oldsixxiaolv.github.io";
const README_DECL = `本项目部署在**用户站仓库** \`${PUBLISH_REPO}\`，内容铺在域名根 \`/\`。`;
const DEPLOY_DECL = `- 仓库：\`${PUBLISH_REPO}\`（**用户站仓库**，内容铺在域名根 \`/\`）`;

const README_BASE = [
  "# 夹具 README",
  "",
  README_DECL,
  "",
  "## 日常发布",
  "",
  "```bash",
  "git push origin main",
  "```",
  "",
].join("\n");

const DEPLOY_BASE = [
  "# 夹具部署说明",
  "",
  DEPLOY_DECL,
  "",
  "## 二、日常发布",
  "",
  "```bash",
  "git push origin main",
  "```",
  "",
].join("\n");

/**
 * 夹具里的 package.json —— **DP19 要靠它数出 build 链的段数**
 * （口径与真仓的 DS2 一致：按 `&&` 切段）。
 * ⚠️ 段数决定 DP19 算出来的「最坏耗时下限」：真仓现在是 122 段 ⇒ 下限 31 分钟；
 *   这里给 **40 段** ⇒ 下限 10 分钟 ⇒ 夹具里 build job 的 `timeout-minutes: 30`
 *   仍然兜得住（基线档必须判绿），而「改小到 5 分钟」那一档会判红 ✓。
 */
const PKG_JSON = JSON.stringify(
  {
    name: "mh-deploytarget-fixture",
    private: true,
    scripts: {
      build: Array.from({ length: 40 }, (_, i) => `npm run step${i + 1}`).join(" && "),
    },
  },
  null,
  2
);

/**
 * 夹具里的部署工作流 —— 与真仓同构：钉到 SHA 的 action、带行尾版本注释、
 * 顶层只读 permissions、concurrency（不杀在途）、每个 job 都有 timeout-minutes。
 * ⚠️ 这里写的 SHA 必须与门禁里的**基线表**一致，否则基线档（N0）会被 DP7 判红。
 * ⚠️ 三个 job（build / deploy / verify-live）与真仓同构 —— DP16 要靠
 *   「执行 Pages 部署的那个 job」来认谁有资格持写权限 ⇒ 夹具里必须真的有那个 job。
 * ⚠️ 等待步骤里必须有「现读 max-age」的逻辑 ⇒ 否则基线档会被 DP20 判红
 *   （DP20 守的就是「预算不许写死成常数」）。
 */
const WORKFLOW_YML = [
  "name: Deploy MeteoHub",
  "",
  "on:",
  "  push:",
  "    branches: [main]",
  "  workflow_dispatch: {}",
  "",
  "permissions:",
  "  contents: read",
  "",
  "concurrency:",
  "  group: pages",
  "  cancel-in-progress: false",
  "",
  "jobs:",
  "  build:",
  "    runs-on: ubuntu-latest",
  "    timeout-minutes: 30",
  "    permissions:",
  "      contents: read",
  "    steps:",
  "      - name: Checkout",
  "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
  "        with:",
  "          persist-credentials: false",
  "      - name: Setup Node 22",
  "        uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7",
  "      - name: Install dependencies",
  "        run: npm ci",
  "        env:",
  "          NPM_CONFIG_REGISTRY: https://registry.npmjs.org",
  "          NPM_CONFIG_REPLACE_REGISTRY_HOST: always",
  "      - name: Strip macOS resource forks from _site/",
  "        run: find _site -name '._*' -type f -delete",
  "      - name: Upload Pages artifact",
  "        uses: actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9 # v5",
  "      - name: Assert no macOS resource forks in artifact",
  "        run: |",
  "          leftover=$(find _site \\( -name '._*' -o -name '.DS_Store' \\) -type f | wc -l)",
  "          if [ \"$leftover\" -ne 0 ]; then",
  "            echo \"::error::产物里还有 $leftover 个垃圾文件\"",
  "            exit 1",
  "          fi",
  "",
  "  deploy:",
  "    needs: build",
  "    runs-on: ubuntu-latest",
  "    timeout-minutes: 15",
  "    permissions:",
  "      contents: read",
  "      pages: write",
  "      id-token: write",
  "    steps:",
  "      - name: Deploy to GitHub Pages",
  "        uses: actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346 # v5",
  "",
  "  verify-live:",
  "    needs: deploy",
  "    runs-on: ubuntu-latest",
  "    timeout-minutes: 25",
  "    permissions:",
  "      contents: read",
  "    steps:",
  "      - name: Wait until the deployed build is live",
  "        run: |",
  "          url=$(node -e \"console.log(require('./src/_data/site.js').url)\")",
  "          want=$(sed -n 's/^# generated-at: //p' _site/robots.txt | head -n 1 || true)",
  "          ttl=$(curl -sI --max-time 15 \"$url/robots.txt\" | tr -d '\\r' | grep -i '^cache-control:' | sed -n 's/.*max-age=\\([0-9][0-9]*\\).*/\\1/p' | head -n 1)",
  "          case \"$ttl\" in ''|*[!0-9]*) ttl=600 ;; esac",
  "          [ \"$ttl\" -lt 600 ] && ttl=600",
  "          budget=$(( ttl + 120 ))",
  "          [ \"$budget\" -gt 1200 ] && budget=1200",
  "          deadline=$(( $(date +%s) + budget ))",
  "          got=$(curl -s --max-time 15 \"$url/robots.txt\" | sed -n 's/^# generated-at: //p' | head -n 1 || true)",
  "          if [ -n \"$got\" ] && [ \"$got\" = \"$want\" ]; then exit 0; fi",
  "          echo \"::error::线上在 ${budget}s 内没有切到这次部署的内容\"",
  "          exit 1",
  "      - name: Check the live site against the deployed artifact",
  "        run: node scripts/check-live-site.cjs",
  "",
].join("\n");

/**
 * 夹具里的站点数据文件 —— verify-live job 的 `node -e` 会 require 它。
 * ⚠️ 必须存在：否则 DP13 判「require 指向的文件不存在」⇒ 基线档就红了。
 */
const SITE_JS = 'module.exports = { url: "https://example.test" };\n';

/** 夹具里的线上核查脚本（stub）—— 只用 Node 内置模块 ⇒ 基线档 DP13 必须绿。 */
const LIVE_SITE_CJS = 'const fs = require("fs");\nconst path = require("path");\nmodule.exports = { fs, path };\n';

/**
 * 夹具里的 Dependabot 配置 —— 与真仓同构：version: 2 + 两个生态 + 各自的 schedule。
 * ⚠️ 这里刻意用**本仓自己写的那种扁平形状**（每个生态一个 `- package-ecosystem:`
 *   开头的条目）—— 门禁的解析器只认这个形状，别的写法会判红（fail closed）。
 */
const DEPENDABOT_BASE = [
  "version: 2",
  "updates:",
  "  - package-ecosystem: \"github-actions\"",
  "    directory: \"/\"",
  "    schedule:",
  "      interval: \"weekly\"",
  "  - package-ecosystem: \"npm\"",
  "    directory: \"/\"",
  "    schedule:",
  "      interval: \"weekly\"",
  "",
].join("\n");

/* ========== 副本构造 ========== */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-deploytarget-selftest-"));

/** 建一个独立夹具（临时 git 仓 + 合成文档），在副本上注入。 */
function buildFixture(mutate) {
  const state = {
    readme: README_BASE,
    deploy: DEPLOY_BASE,
    remote: GOOD_URL,
    workflow: WORKFLOW_YML,
    dependabot: DEPENDABOT_BASE,
    siteJs: SITE_JS,
    liveSiteCjs: LIVE_SITE_CJS,
    /* package.json —— DP19 要靠它数出 build 链的段数（没有它 ⇒ DP19 判不了 ⇒ 判红）。 */
    pkg: PKG_JSON,
    /* 额外的工作流文件（DP15 扫的是 .github/workflows/ 下的**全部**工作流，
       不只是 deploy.yml ⇒ 需要能放进第二份工作流来验）。 */
    extraWorkflows: [],
  };
  if (mutate) mutate(state);
  const dir = fs.mkdtempSync(path.join(tmp, "case-"));
  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src", "_data"), { recursive: true });
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  if (state.readme !== null) fs.writeFileSync(path.join(dir, "README.md"), state.readme);
  if (state.deploy !== null) fs.writeFileSync(path.join(dir, "docs", "DEPLOY.md"), state.deploy);
  if (state.workflow !== null) {
    fs.writeFileSync(path.join(dir, ".github", "workflows", "deploy.yml"), state.workflow);
  }
  for (const w of state.extraWorkflows || []) {
    fs.writeFileSync(path.join(dir, ".github", "workflows", w.name), w.content);
  }
  if (state.dependabot !== null) {
    fs.writeFileSync(path.join(dir, ".github", "dependabot.yml"), state.dependabot);
  }
  if (state.siteJs !== null) {
    fs.writeFileSync(path.join(dir, "src", "_data", "site.js"), state.siteJs);
  }
  if (state.liveSiteCjs !== null) {
    fs.writeFileSync(path.join(dir, "scripts", "check-live-site.cjs"), state.liveSiteCjs);
  }
  if (state.pkg !== null) {
    fs.writeFileSync(path.join(dir, "package.json"), state.pkg);
  }
  const quiet = { stdio: ["ignore", "ignore", "ignore"] };
  execFileSync("git", ["init", "-q"], { cwd: dir, ...quiet });
  if (state.remote !== null) {
    execFileSync("git", ["remote", "add", "origin", state.remote], { cwd: dir, ...quiet });
  }
  return dir;
}

/** 跑一次门禁（夹具通过 DPT_ROOT 注入）。 */
function runGate(gatePath, fixtureDir) {
  const env = { ...process.env, DPT_ROOT: fixtureDir };
  const r = spawnSync(process.execPath, [gatePath], { env, encoding: "utf8", cwd: ROOT });
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}` };
}

/* ========== 注入档 ========== */

const MUT = {
  /** 发布命令的远端改成一个不存在的名字 ⇒ DP1。 */
  remoteMissing: (s) => {
    s.readme = replaceOnce(s.readme, "git push origin main", "git push nosuchremote main");
    s.deploy = replaceOnce(s.deploy, "git push origin main", "git push nosuchremote main");
  },
  /** build job 的超时上限改到兜不住链长的地步 ⇒ DP19。 */
  buildTimeoutTooSmall: (s) => {
    s.workflow = replaceOnce(s.workflow, "    timeout-minutes: 30\n", "    timeout-minutes: 5\n");
  },
  /** 等待预算改回写死常数（不现读线上 TTL）⇒ DP20。 */
  waitBudgetHardcoded: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          ttl=$(curl -sI --max-time 15 \"$url/robots.txt\" | tr -d '\\r' | grep -i '^cache-control:' | sed -n 's/.*max-age=\\([0-9][0-9]*\\).*/\\1/p' | head -n 1)\n" +
        "          case \"$ttl\" in ''|*[!0-9]*) ttl=600 ;; esac\n" +
        "          [ \"$ttl\" -lt 600 ] && ttl=600\n" +
        "          budget=$(( ttl + 120 ))\n",
      "          budget=600\n"
    );
  },
  /** package.json 读不出来 ⇒ DP19 判不了 ⇒ 判红（fail closed）。 */
  pkgMissing: (s) => {
    s.pkg = null;
  },
  /** 等待预算的上限被调到比该 job 的 timeout 还大 ⇒ DP21（预算跑满时 job 会被杀掉）。 */
  waitBudgetCapTooBig: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          [ \"$budget\" -gt 1200 ] && budget=1200\n",
      "          [ \"$budget\" -gt 1500 ] && budget=1500\n"
    );
  },
  /** 等待预算**根本没有上限** ⇒ DP21（TTL 一涨，预算就可能超过 job 上限）。 */
  waitBudgetCapMissing: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          [ \"$budget\" -gt 1200 ] && budget=1200\n",
      ""
    );
  },
  /** strip 步骤**整个没了** ⇒ DP22（产物里的 AppleDouble 旁文件没人拦）。 */
  stripStepMissing: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Strip macOS resource forks from _site/\n        run: find _site -name '._*' -type f -delete\n",
      ""
    );
  },
  /** strip 把失败吞掉（`|| true`）⇒ DP22（strip 失败 ⇒ 照常上传，无人报错）。 */
  stripSwallowsFailure: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "        run: find _site -name '._*' -type f -delete\n",
      "        run: find _site -name '._*' -type f -delete || true\n"
    );
  },
  /** strip 之后的自证**没了** ⇒ DP23（「命令跑过了」≠「真的删干净了」）。 */
  stripAssertMissing: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      [
        "      - name: Assert no macOS resource forks in artifact\n",
        "        run: |\n",
        "          leftover=$(find _site \\( -name '._*' -o -name '.DS_Store' \\) -type f | wc -l)\n",
        "          if [ \"$leftover\" -ne 0 ]; then\n",
        "            echo \"::error::产物里还有 $leftover 个垃圾文件\"\n",
        "            exit 1\n",
        "          fi\n",
      ].join(""),
      ""
    );
  },
  /** 必须判绿：自证用**另一种等价写法**（`!= "0"` 而不是 `-ne 0`）⇒ 不许假红。 */
  stripAssertAltSpelling: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          if [ \"$leftover\" -ne 0 ]; then\n",
      "          if [ \"$leftover\" != \"0\" ]; then\n"
    );
  },
  /**
   * strip 与它的自证**整块挪到上传之后** ⇒ DP22（它清的是已经传上去的产物）。
   * ⚠️ 必须**整块**挪：只挪 strip 会让自证跑到 strip 前面去 ⇒ 那样红因是
   * {DP22, DP23} 两处 ⇒ 红因不纯（分不清是哪一条判据坏的）。
   */
  stripAfterUpload: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      [
        "      - name: Strip macOS resource forks from _site/\n",
        "        run: find _site -name '._*' -type f -delete\n",
      ].join(""),
      ""
    );
    s.workflow = replaceOnce(
      s.workflow,
      [
        "      - name: Upload Pages artifact\n",
        "        uses: actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9 # v5\n",
      ].join(""),
      [
        "      - name: Upload Pages artifact\n",
        "        uses: actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9 # v5\n",
        "      - name: Strip macOS resource forks from _site/\n",
        "        run: find _site -name '._*' -type f -delete\n",
      ].join("")
    );
  },
  /** 远端存在，但指向别的仓库 ⇒ DP2。 */
  remoteWrongRepo: (s) => {
    s.remote = OTHER_URL;
  },
  /** 发布命令推到不触发部署的分支 ⇒ DP3。 */
  branchNotTriggered: (s) => {
    s.readme = replaceOnce(s.readme, "git push origin main", "git push origin release");
    s.deploy = replaceOnce(s.deploy, "git push origin main", "git push origin release");
  },
  /** 发布命令被删光 ⇒ DP4。 */
  commandsWiped: (s) => {
    s.readme = replaceOnce(s.readme, "git push origin main", "");
    s.deploy = replaceOnce(s.deploy, "git push origin main", "");
  },
  /** 部署工作流缺失 ⇒ 触发分支读不到（DP3 判不了，必须报出来）。 */
  workflowMissing: (s) => {
    s.workflow = null;
  },
  /** 一个远端都没有（同时删掉发布命令，否则 DP1 会先报出来） ⇒ DP4。 */
  noRemotes: (s) => {
    s.remote = null;
    s.readme = replaceOnce(s.readme, "git push origin main", "");
    s.deploy = replaceOnce(s.deploy, "git push origin main", "");
  },
  /** 发布仓库声明被删光 ⇒ DP4。 */
  declarationWiped: (s) => {
    s.readme = replaceOnce(s.readme, README_DECL, "本项目部署在 GitHub Pages 上，内容铺在域名根 `/`。");
    s.deploy = replaceOnce(s.deploy, DEPLOY_DECL, "- 仓库信息见 README。");
  },
  /** 活文档缺一份（docs/DEPLOY.md 不在） ⇒ DP4。 */
  docMissing: (s) => {
    s.deploy = null;
  },
  /**
   * action 只 pin 到 tag（可移动引用）⇒ DP5
   * （OpenSSF Scorecard 的 Pinned-Dependencies 判据：GitHub workflows 在扫描面里）。
   */
  actionUnpinned: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      "actions/checkout@v7"
    );
  },
  /** action 引用被删光 ⇒ DP5（覆盖度自证：判据从未被执行过）。 */
  actionsWiped: (s) => {
    s.workflow = s.workflow
      .split("\n")
      .filter((l) => !/^\s*uses:/.test(l))
      .join("\n");
  },
  /** 顶层 permissions 给了写权限 ⇒ DP6（每个 job 都持有）。 */
  topLevelWrite: (s) => {
    s.workflow = replaceOnce(s.workflow, "permissions:\n  contents: read", "permissions:\n  contents: write");
  },
  /** 顶层 permissions 整个没写 ⇒ DP6（用仓库默认权限，可能 read-write）。 */
  noTopLevelPermissions: (s) => {
    s.workflow = replaceOnce(s.workflow, "permissions:\n  contents: read\n\n", "");
  },
  /**
   * 顶层 permissions 写成**标量** `write-all` ⇒ DP6。
   * ⚠️ 官方 workflow-syntax 里 `permissions: write-all` 是合法写法（等价于全部作用域可写）
   *   ⇒ 只认块式的解析器会让它**整条逃过**（2026-10-29 场次用隔离探针实测坐实过）。
   */
  topLevelWriteAll: (s) => {
    s.workflow = replaceOnce(s.workflow, "permissions:\n  contents: read", "permissions: write-all");
  },
  /** 顶层 permissions 写成标量 `read-all` ⇒ 必须判绿（官方合法写法：全部作用域只读）。 */
  topLevelReadAll: (s) => {
    s.workflow = replaceOnce(s.workflow, "permissions:\n  contents: read", "permissions: read-all");
  },
  /** 顶层 permissions 写成读不懂的形状 ⇒ DP6（判不了 ≠ 没有 ⇒ fail closed）。 */
  topLevelUnreadable: (s) => {
    s.workflow = replaceOnce(s.workflow, "permissions:\n  contents: read", "permissions: bogus-value");
  },
  /** build job 拿到 contents: write ⇒ DP16（跑仓内代码的 job 持写权限）。 */
  buildJobWrite: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    permissions:\n      contents: read",
      "  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    permissions:\n      contents: write"
    );
  },
  /** verify-live job 拿到 id-token: write ⇒ DP16（它能铸 OIDC JWT 却不执行部署）。 */
  verifyLiveJobWrite: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  verify-live:\n    needs: deploy\n    runs-on: ubuntu-latest\n    timeout-minutes: 25\n    permissions:\n      contents: read",
      "  verify-live:\n    needs: deploy\n    runs-on: ubuntu-latest\n    timeout-minutes: 25\n    permissions:\n      contents: read\n      id-token: write"
    );
  },
  /** deploy job 拿到 pages/id-token 之外的写权限 ⇒ DP16（超出需要的写权限）。 */
  deployJobExtraWrite: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "    permissions:\n      contents: read\n      pages: write\n      id-token: write",
      "    permissions:\n      contents: write\n      pages: write\n      id-token: write"
    );
  },
  /** build job 的 permissions 写成标量 write-all ⇒ DP16（标量写法同样是全量写）。 */
  buildJobWriteAll: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    permissions:\n      contents: read",
      "  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    permissions: write-all"
    );
  },
  /** build job 的 permissions 写成读不懂的形状 ⇒ DP16（判不了 ≠ 没有 ⇒ fail closed）。 */
  buildJobUnreadable: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    permissions:\n      contents: read",
      "  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    permissions: bogus-value"
    );
  },
  /** deploy job 的 permissions 改成流式写法 ⇒ 必须判绿（合法写法不误伤）。 */
  deployJobFlowPermissions: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "    permissions:\n      contents: read\n      pages: write\n      id-token: write",
      "    permissions: {contents: read, pages: write, id-token: write}"
    );
  },
  /**
   * 换成 node20 时代的 action（checkout v4 = node20）⇒ DP7（运行时低于 node24 底线）。
   * 夹具用的 SHA 就是仓库上一轮钉过的那串（11d5960a…，v4）。
   */
  actionNode20: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
      "actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4"
    );
  },
  /**
   * 换一串**仍是 node24**、但没登记进基线表的字节（checkout v5）⇒ DP7（钉的 SHA 与基线表不一致）。
   * 这一档要证的是「版本判不出来」这件事也会被报出来 —— 不是所有不一致都长得像「降级」。
   */
  actionPinDrift: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
      "actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5"
    );
  },
  /** 引入一个不在底线表/基线表里的 action ⇒ DP7（判不出它的运行时）。 */
  actionUnknown: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Setup Node 22",
      "      - name: Some Unknown Action\n" +
        "        uses: actions/some-unknown-action@0123456789abcdef0123456789abcdef01234567 # v1\n" +
        "      - name: Setup Node 22"
    );
  },
  /** 字节没变、而行尾注释的版本号与基线表对不上 ⇒ DP7（注释会撒谎）。 */
  actionTagLie: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v6"
    );
  },
  /** concurrency 段整个没写 ⇒ DP8（并发部署 ⇒ 旧部署可能后到、覆盖新部署）。 */
  concurrencyMissing: (s) => {
    s.workflow = replaceOnce(s.workflow, "concurrency:\n  group: pages\n  cancel-in-progress: false\n\n", "");
  },
  /** 又把 cancel-in-progress 写回 true ⇒ DP8（会杀掉在途的生产部署）。 */
  concurrencyCancels: (s) => {
    s.workflow = replaceOnce(s.workflow, "cancel-in-progress: false", "cancel-in-progress: true");
  },
  /** 某个 job 不写 timeout-minutes ⇒ DP9（挂死时能独占 concurrency group 六小时）。 */
  jobNoTimeout: (s) => {
    s.workflow = replaceOnce(s.workflow, "    timeout-minutes: 30\n", "");
  },
  /** jobs 段整个没写 ⇒ DP9（读不到任何 job ⇒ 挂死兜底判不了）。 */
  jobsMissing: (s) => {
    s.workflow = replaceOnce(s.workflow, "jobs:\n  build:\n", "");
  },
  /** 依赖安装改成 npm install（绕过锁文件）⇒ DP10（构建不再可复现）。 */
  installNotCi: (s) => {
    s.workflow = replaceOnce(s.workflow, "        run: npm ci", "        run: npm install");
  },
  /** registry 整块没写 ⇒ DP11（CI 会照用锁文件里指向第三方镜像的 resolved）。 */
  registryEnvMissing: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "        env:\n          NPM_CONFIG_REGISTRY: https://registry.npmjs.org\n" +
        "          NPM_CONFIG_REPLACE_REGISTRY_HOST: always\n",
      ""
    );
  },
  /** registry 指向第三方镜像 ⇒ DP11（发布管线架在别人的可用性上）。 */
  registryThirdParty: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "NPM_CONFIG_REGISTRY: https://registry.npmjs.org",
      "NPM_CONFIG_REGISTRY: https://registry.npmmirror.com"
    );
  },
  /** 只设了 registry、没设 replace-registry-host ⇒ DP11（npm 默认不改 resolved 的主机）。 */
  replaceHostMissing: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          NPM_CONFIG_REPLACE_REGISTRY_HOST: always\n",
      ""
    );
  },
  /** 整份 dependabot 配置没有 ⇒ DP12（钉住的 SHA 没人替它往前推）。 */
  dependabotMissing: (s) => {
    s.dependabot = null;
  },
  /** 配置在、但没有 version: 2 ⇒ DP12（GitHub 会**整份忽略**它 ⇒ 机制其实不在）。 */
  dependabotNoVersion: (s) => {
    s.dependabot = replaceOnce(s.dependabot, "version: 2\n", "");
  },
  /** 缺 github-actions 生态 ⇒ DP12（action 那一维回到「靠自觉」）。 */
  dependabotNoGithubActions: (s) => {
    s.dependabot = replaceOnce(
      s.dependabot,
      "  - package-ecosystem: \"github-actions\"\n    directory: \"/\"\n" +
        "    schedule:\n      interval: \"weekly\"\n",
      ""
    );
  },
  /** npm 那条没有 schedule ⇒ DP12（看着在配置里，实际一条都不会跑）。 */
  dependabotNoSchedule: (s) => {
    s.dependabot = replaceOnce(
      s.dependabot,
      "  - package-ecosystem: \"npm\"\n    directory: \"/\"\n" +
        "    schedule:\n      interval: \"weekly\"\n",
      "  - package-ecosystem: \"npm\"\n    directory: \"/\"\n"
    );
  },
  /** npm 那条的 directory 写错 ⇒ DP12（清单在仓库根；目录不对 ⇒ 一条都不跑）。 */
  dependabotWrongDirectory: (s) => {
    s.dependabot = replaceOnce(
      s.dependabot,
      "  - package-ecosystem: \"npm\"\n    directory: \"/\"\n",
      "  - package-ecosystem: \"npm\"\n    directory: \"/scripts\"\n"
    );
  },
  /** 线上核查脚本引入第三方依赖 ⇒ DP13（那个 job 里没有 node_modules ⇒ 核查会崩）。 */
  liveScriptThirdParty: (s) => {
    s.liveSiteCjs = `const cheerio = require("cheerio");\n${s.liveSiteCjs}`;
  },
  /** 站点数据文件引入第三方依赖 ⇒ DP13（`node -e` 那一步就会崩）。 */
  siteJsThirdParty: (s) => {
    s.siteJs = `const jsdom = require("jsdom");\n${s.siteJs}`;
  },
  /** require 的参数不是字面量 ⇒ DP13（判不了 ⇒ 必须当成「可能有」来报）。 */
  liveScriptDynamicRequire: (s) => {
    s.liveSiteCjs = `const name = "fs";\nconst mod = require(name);\n${s.liveSiteCjs}`;
  },
  /**
   * 等待步骤改成「只探测 HTTP 状态码」⇒ DP14a
   * （旧部署也返回 200 ⇒ 等到的是旧版本，不是这次部署的内容）。
   * ⚠️ 这一档**保留**收尾的 `exit 1` ⇒ 只触发 DP14a，红因归属才纯净。
   */
  waitStepStatusOnly: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Wait until the deployed build is live\n",
      "      - name: Wait until the site responds\n"
    );
    s.workflow = replaceOnce(
      s.workflow,
      "          want=$(sed -n 's/^# generated-at: //p' _site/robots.txt | head -n 1 || true)\n",
      ""
    );
    s.workflow = replaceOnce(
      s.workflow,
      "          got=$(curl -s --max-time 15 \"$url/robots.txt\" | sed -n 's/^# generated-at: //p' | head -n 1 || true)\n",
      "          code=$(curl -s -o /dev/null -w '%{http_code}' \"$url/\" || true)\n"
    );
    s.workflow = replaceOnce(
      s.workflow,
      "          if [ -n \"$got\" ] && [ \"$got\" = \"$want\" ]; then exit 0; fi\n",
      "          if [ \"$code\" = \"200\" ]; then exit 0; fi\n"
    );
  },
  /**
   * 等待步骤的收尾不判红退出 ⇒ DP14b
   * （静默继续 ⇒ 旧站点的路由与 canonical 恰好一致时，核查门禁会全绿 ⇒ 假绿）。
   */
  waitStepSilentTimeout: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          echo \"::error::线上在 ${budget}s 内没有切到这次部署的内容\"\n          exit 1\n",
      "          echo \"::warning::线上在 ${budget}s 内没有切到这次部署的内容\"\n"
    );
  },
  /** 等待步骤被挪到核查步骤**之后** ⇒ DP14c（顺序反了 ⇒ 等于没等）。 */
  waitStepAfterCheck: (s) => {
    const waitStep = [
      "      - name: Wait until the deployed build is live",
      "        run: |",
      "          url=$(node -e \"console.log(require('./src/_data/site.js').url)\")",
      "          want=$(sed -n 's/^# generated-at: //p' _site/robots.txt | head -n 1 || true)",
      "          ttl=$(curl -sI --max-time 15 \"$url/robots.txt\" | tr -d '\\r' | grep -i '^cache-control:' | sed -n 's/.*max-age=\\([0-9][0-9]*\\).*/\\1/p' | head -n 1)",
      "          case \"$ttl\" in ''|*[!0-9]*) ttl=600 ;; esac",
      "          [ \"$ttl\" -lt 600 ] && ttl=600",
      "          budget=$(( ttl + 120 ))",
      "          [ \"$budget\" -gt 1200 ] && budget=1200",
      "          deadline=$(( $(date +%s) + budget ))",
      "          got=$(curl -s --max-time 15 \"$url/robots.txt\" | sed -n 's/^# generated-at: //p' | head -n 1 || true)",
      "          if [ -n \"$got\" ] && [ \"$got\" = \"$want\" ]; then exit 0; fi",
      "          echo \"::error::线上在 ${budget}s 内没有切到这次部署的内容\"",
      "          exit 1",
      "",
    ].join("\n");
    s.workflow = replaceOnce(s.workflow, waitStep, "");
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Check the live site against the deployed artifact\n        run: node scripts/check-live-site.cjs\n",
      "      - name: Check the live site against the deployed artifact\n        run: node scripts/check-live-site.cjs\n" + waitStep
    );
  },
  /** 核查步骤整个被删掉 ⇒ DP14d（线上核查静默停摆，没有任何门禁会发现）。 */
  liveCheckRemoved: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Check the live site against the deployed artifact\n        run: node scripts/check-live-site.cjs\n",
      ""
    );
  },
  /**
   * 等待步骤拿「产物 vs 产物」比构建标记（**标记不去线上取**）⇒ DP14a
   * —— 独立复核抓到的**高危假绿**：恒等比较恒为真 ⇒ 看着在等、其实没等。
   * ⚠️ **只换「取构建标记」那一行**（取 TTL 的那行**保持原样**）：
   *   两处都换的话，注入就同时破坏了 DP20 的事实（预算不再现读线上 TTL）
   *   ⇒ 这一档会同时触发 {DP14, DP20} ⇒ **红因归属不纯**
   *   （自测框架要求「一个注入只触发一条判据」，否则这一档判红时
   *   分不清是 DP14 坏了还是 DP20 坏了）。
   *   ⚠️ 正因为「取 TTL 的那行」**还在**（它也引用线上 robots.txt），
   *   DP14 原先第 ③ 条（「还有一次去线上取 robots.txt」）**已经不够用了**
   *   ⇒ 门禁这一轮同步收紧了第 ④ 条（构建标记必须有一条**不绑在产物上**的提取）。
   */
  waitComparesArtifactToItself: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          got=$(curl -s --max-time 15 \"$url/robots.txt\" | sed -n 's/^# generated-at: //p' | head -n 1 || true)",
      "          got=$(sed -n 's/^# generated-at: //p' _site/robots.txt | head -n 1 || true)"
    );
  },
  /**
   * 等待步骤把线上正文**先存进变量**、下一行再提取构建标记 ⇒ **必须判绿**。
   * ⚠️ 这一档是 DP14 第 ④ 条收紧后的**假红清单**：
   *   收紧后的判据判的是「提到 generated-at 的那一行**不含** _site/robots.txt」，
   *   **没有**要求「同一行必须出现 robots.txt」——
   *   因为「先取正文、再提取标记」是同样合法的写法（两行）⇒ 若按同行判就会假红。
   */
  waitStampFromVariable: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          got=$(curl -s --max-time 15 \"$url/robots.txt\" | sed -n 's/^# generated-at: //p' | head -n 1 || true)",
      "          live=$(curl -s --max-time 15 \"$url/robots.txt\")\n" +
        "          got=$(printf '%s\\n' \"$live\" | sed -n 's/^# generated-at: //p' | head -n 1 || true)"
    );
  },
  /** 等待步骤只有失败出口（没有 `exit 0`）⇒ DP14e（每次都走满预算才判红）。 */
  waitNoSuccessExit: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          if [ -n \"$got\" ] && [ \"$got\" = \"$want\" ]; then exit 0; fi\n",
      ""
    );
  },
  /** 核查步骤带 `if: false` ⇒ DP14f（这一步永远不执行 ⇒ 核查名存实亡）。 */
  liveCheckNeverRuns: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Check the live site against the deployed artifact\n        run: node scripts/check-live-site.cjs\n",
      "      - name: Check the live site against the deployed artifact\n        if: false\n        run: node scripts/check-live-site.cjs\n"
    );
  },
  /** 核查步骤带 `continue-on-error: true` ⇒ DP14g（它失败也不会让 job 失败）。 */
  liveCheckSwallowsFailure: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "      - name: Check the live site against the deployed artifact\n        run: node scripts/check-live-site.cjs\n",
      "      - name: Check the live site against the deployed artifact\n        continue-on-error: true\n        run: node scripts/check-live-site.cjs\n"
    );
  },
  /** 触发器里多一个 pull_request ⇒ DP15（不在允许集里）。 */
  triggerPullRequest: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  workflow_dispatch: {}\n",
      "  pull_request:\n    branches: [main]\n  workflow_dispatch: {}\n"
    );
  },
  /** 触发器里多一个 pull_request_target ⇒ DP15（危险事件类型：pwn request）。 */
  triggerPullRequestTarget: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  workflow_dispatch: {}\n",
      "  pull_request_target:\n    types: [opened]\n  workflow_dispatch: {}\n"
    );
  },
  /** 触发器里多一个 workflow_run ⇒ DP15（危险事件类型：权限继承被绕过）。 */
  triggerWorkflowRun: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  workflow_dispatch: {}\n",
      "  workflow_run:\n    workflows: [Other]\n  workflow_dispatch: {}\n"
    );
  },
  /** 另加一份带危险触发器的工作流 ⇒ DP15（证明扫的是**全部**工作流，不只是 deploy.yml）。 */
  secondWorkflowDangerous: (s) => {
    s.extraWorkflows = [
      {
        name: "extra.yml",
        content:
          "name: Extra\non:\n  pull_request_target:\n    types: [opened]\n" +
          "permissions:\n  contents: read\n" +
          "jobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
      },
    ];
  },
  /** 另加一份 on: 段读不出来的工作流 ⇒ DP15（fail closed：判不了 ≠ 没有）。 */
  secondWorkflowUnparsable: (s) => {
    s.extraWorkflows = [
      {
        name: "broken.yml",
        content:
          "name: Broken\non:\npermissions:\n  contents: read\n" +
          "jobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
      },
    ];
  },
  /** 注释里提到 pull_request_target ⇒ 必须判绿（注释不是事件名）。 */
  triggerCommentOnly: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  workflow_dispatch: {}\n",
      "  # 绝不要加 pull_request_target（那是 pwn request）\n  workflow_dispatch: {}\n"
    );
  },
  /** 另一份工作流用流式写法 on: [push, workflow_dispatch] ⇒ 必须判绿（合法写法不误伤）。 */
  secondWorkflowFlowStyle: (s) => {
    s.extraWorkflows = [
      {
        name: "flow.yml",
        content:
          "name: Flow\non: [push, workflow_dispatch]\n" +
          "permissions:\n  contents: read\n" +
          "jobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
      },
    ];
  },
  /** 另加一份工作流、顶层 permissions 写成标量 write-all ⇒ DP6（顶层只对一份工作流设防＝漏）。 */
  secondWorkflowTopLevelWriteAll: (s) => {
    s.extraWorkflows = [
      {
        name: "extra-write.yml",
        content:
          "name: Extra\non:\n  push:\n    branches: [main]\n" +
          "permissions: write-all\n" +
          "jobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
      },
    ];
  },
  /** 另加一份工作流、顶层压根没写 permissions ⇒ DP6（顶层不写＝用仓库默认权限）。 */
  secondWorkflowNoTopLevelPermissions: (s) => {
    s.extraWorkflows = [
      {
        name: "extra-noperms.yml",
        content:
          "name: Extra\non:\n  push:\n    branches: [main]\n" +
          "jobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
      },
    ];
  },
  /**
   * 另加一份工作流，它的 job 持写权限 ⇒ DP16
   * （证明扫的是**全部**工作流，不只是 deploy.yml —— 与 DP15 的 N56 / N57 同一套路）。
   */
  secondWorkflowJobWrite: (s) => {
    s.extraWorkflows = [
      {
        name: "extra-release.yml",
        content:
          "name: Extra\non:\n  push:\n    branches: [main]\n" +
          "permissions:\n  contents: read\n" +
          "jobs:\n  publish:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: write\n" +
          "    steps:\n      - run: echo hi\n",
      },
    ];
  },
  /** checkout 少了 persist-credentials: false ⇒ DP17（凭据留在工作区）。 */
  checkoutNoPersist: (s) => {
    s.workflow = replaceOnce(s.workflow, "        with:\n          persist-credentials: false\n", "");
  },
  /** persist-credentials 显式写 true ⇒ DP17（同样是把凭据留在工作区）。 */
  checkoutPersistTrue: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          persist-credentials: false",
      "          persist-credentials: true"
    );
  },
  /** persist-credentials 写成读不懂的形状 ⇒ DP17（fail closed：判不了 ≠ 没有）。 */
  checkoutPersistUnknown: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "          persist-credentials: false",
      "          persist-credentials: ${{ inputs.keep }}"
    );
  },
  /**
   * 另加一份工作流、它的 checkout 没写 persist-credentials ⇒ DP17
   * （证明扫的是**全部**工作流，不只是 deploy.yml —— 与 DP15 / DP16 同一套路）。
   */
  secondWorkflowCheckoutNoPersist: (s) => {
    s.extraWorkflows = [
      {
        name: "extra-checkout.yml",
        content:
          "name: Extra\non:\n  push:\n    branches: [main]\n" +
          "permissions:\n  contents: read\n" +
          "jobs:\n  x:\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n" +
          "    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7\n",
      },
    ];
  },
  /** 流式写法的 with（官方合法写法）⇒ 必须判绿，不许假红。 */
  checkoutFlowWith: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "        with:\n          persist-credentials: false",
      "        with: {persist-credentials: false}"
    );
  },
  /** timeout-minutes 写成一个挡不住事的大数 ⇒ DP9（兜底等于没有兜底）。 */
  timeoutTooBig: (s) => {
    s.workflow = replaceOnce(s.workflow, "    timeout-minutes: 30", "    timeout-minutes: 360");
  },
  /** timeout-minutes 的值读不出来 ⇒ DP9（fail closed：判不了 ≠ 没有）。 */
  timeoutUnreadable: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "    timeout-minutes: 30",
      "    timeout-minutes: ${{ matrix.minutes }}"
    );
  },
  /** 核查 job 的 needs 改成 build（与部署 job 并行）⇒ DP18（核查没排在部署之后）。 */
  liveCheckNeedsBuild: (s) => {
    s.workflow = replaceOnce(s.workflow, "    needs: deploy\n", "    needs: build\n");
  },
  /**
   * 把等待 + 核查两步整体挪进 build job（verify-live job 整个删掉）⇒ DP18。
   * ⚠️ 这是**最严重的那一档**：核查排在部署之前 ⇒ 等待步骤等满 600 秒才判红 ⇒
   *   build job 失败 ⇒ deploy job 被跳过 ⇒ 站点从此不再更新。
   * ⚠️ 而 DP14 对这一档**完全无感**（等待与核查仍同处一个 job、顺序也对）——
   *   这正是「同一件事只让一条判据说话」要靠 DP18 补上的那格。
   */
  liveCheckIntoBuildJob: (s) => {
    const vStart = s.workflow.indexOf("  verify-live:\n");
    if (vStart < 0) throw new Error("夹具里没有 verify-live job");
    const vBlock = s.workflow.slice(vStart);
    s.workflow = s.workflow.slice(0, vStart);
    const wStart = vBlock.indexOf("      - name: Wait until the deployed build is live");
    const cMarker = "        run: node scripts/check-live-site.cjs\n";
    const cEnd = vBlock.indexOf(cMarker) + cMarker.length;
    if (wStart < 0 || cEnd < cMarker.length) throw new Error("夹具里的核查步骤没找到");
    const steps = vBlock.slice(wStart, cEnd);
    const anchor = "\n  deploy:\n";
    if (!s.workflow.includes(anchor)) throw new Error("夹具里没有 deploy job");
    s.workflow = s.workflow.replace(anchor, "\n" + steps + anchor);
  },
  /** needs 写成读不懂的形状 ⇒ DP18（fail closed：判不了 ≠ 没有）。 */
  liveCheckNeedsUnreadable: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "    needs: deploy\n",
      "    needs: ${{ matrix.dep }}\n"
    );
  },
  /**
   * 必须判绿：核查 job **间接**依赖部署 job（verify-live → gate → deploy）
   * —— 依赖链是传递闭包，不能只看直接依赖。
   */
  liveCheckIndirectNeeds: (s) => {
    s.workflow = replaceOnce(
      s.workflow,
      "  verify-live:\n    needs: deploy\n",
      "  gate:\n    needs: deploy\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n" +
        "    steps:\n      - run: echo gate\n\n  verify-live:\n    needs: gate\n"
    );
  },
};

/** 注入档：expect=null 表示期望判绿，否则期望判红且判据集合**恰为** expect。 */
const CASES = [
  { id: "N0", label: "基线（临时 git 仓 + 合成文档）", mutate: null, expect: null },
  { id: "N1", label: "发布命令的远端改成不存在的名字", mutate: MUT.remoteMissing, expect: ["DP1"] },
  { id: "N2", label: "远端存在但指向别的仓库", mutate: MUT.remoteWrongRepo, expect: ["DP2"] },
  { id: "N3", label: "发布命令推到不触发部署的分支", mutate: MUT.branchNotTriggered, expect: ["DP3"] },
  { id: "N4", label: "发布命令被删光", mutate: MUT.commandsWiped, expect: ["DP4"] },
  { id: "N5", label: "部署工作流缺失（触发分支读不到）", mutate: MUT.workflowMissing, expect: ["DP3"] },
  { id: "N6", label: "远端全空（且发布命令删光）", mutate: MUT.noRemotes, expect: ["DP4"] },
  { id: "N7", label: "发布仓库声明被删光", mutate: MUT.declarationWiped, expect: ["DP4"] },
  { id: "N8", label: "活文档缺一份（docs/DEPLOY.md 不在）", mutate: MUT.docMissing, expect: ["DP4"] },
  { id: "N10", label: "action 只 pin 到 tag（没钉到 SHA）", mutate: MUT.actionUnpinned, expect: ["DP5"] },
  /* ⚠️ N11 会**连带**触发 DP16，这不是误报而是耦合的正确表现：
   *   DP16 认「执行部署的那个 job」靠的是**它用了 actions/deploy-pages**；
   *   动作被删光 ⇒ 那个 job 不再是部署 job ⇒ 它手里的 pages: write / id-token: write
   *   就没有归属了 ⇒ DP16 照报（fail closed）。 */
  { id: "N11", label: "action 引用被删光（连带：部署 job 的写权限没了归属）", mutate: MUT.actionsWiped, expect: ["DP16", "DP5"] },
  { id: "N12", label: "顶层 permissions 给了写权限", mutate: MUT.topLevelWrite, expect: ["DP6"] },
  { id: "N13", label: "顶层 permissions 整个没写", mutate: MUT.noTopLevelPermissions, expect: ["DP6"] },
  { id: "N16", label: "action 换成 node20 时代的版本（checkout v4）", mutate: MUT.actionNode20, expect: ["DP7"] },
  { id: "N17", label: "action 钉了没登记进基线表的字节（checkout v5）", mutate: MUT.actionPinDrift, expect: ["DP7"] },
  { id: "N18", label: "引入不在底线表里的 action", mutate: MUT.actionUnknown, expect: ["DP7"] },
  { id: "N19", label: "行尾注释的版本号与基线表对不上", mutate: MUT.actionTagLie, expect: ["DP7"] },
  { id: "N20", label: "concurrency 段整个没写", mutate: MUT.concurrencyMissing, expect: ["DP8"] },
  { id: "N21", label: "cancel-in-progress 写回 true", mutate: MUT.concurrencyCancels, expect: ["DP8"] },
  { id: "N22", label: "某个 job 不写 timeout-minutes", mutate: MUT.jobNoTimeout, expect: ["DP9"] },
  { id: "N23", label: "jobs 段整个没写", mutate: MUT.jobsMissing, expect: ["DP9"] },
  { id: "N28", label: "依赖安装改成 npm install", mutate: MUT.installNotCi, expect: ["DP10"] },
  { id: "N29", label: "registry 的 env 整块没写", mutate: MUT.registryEnvMissing, expect: ["DP11"] },
  { id: "N30", label: "registry 指向第三方镜像", mutate: MUT.registryThirdParty, expect: ["DP11"] },
  { id: "N31", label: "只设 registry、没设 replace-registry-host", mutate: MUT.replaceHostMissing, expect: ["DP11"] },
  { id: "N34", label: "整份 dependabot 配置没有", mutate: MUT.dependabotMissing, expect: ["DP12"] },
  { id: "N35", label: "dependabot 配置没有 version: 2（GitHub 会整份忽略它）", mutate: MUT.dependabotNoVersion, expect: ["DP12"] },
  { id: "N36", label: "dependabot 配置缺 github-actions 生态", mutate: MUT.dependabotNoGithubActions, expect: ["DP12"] },
  { id: "N37", label: "dependabot 配置里 npm 那条没有 schedule", mutate: MUT.dependabotNoSchedule, expect: ["DP12"] },
  { id: "N39", label: "dependabot 配置里 npm 那条的 directory 写错", mutate: MUT.dependabotWrongDirectory, expect: ["DP12"] },
  { id: "N40", label: "线上核查脚本引入第三方依赖（那个 job 里没有 node_modules）", mutate: MUT.liveScriptThirdParty, expect: ["DP13"] },
  { id: "N42", label: "站点数据文件引入第三方依赖（node -e 那一步就会崩）", mutate: MUT.siteJsThirdParty, expect: ["DP13"] },
  { id: "N43", label: "require 的参数不是字面量（判不了 ⇒ 必须当成可能有）", mutate: MUT.liveScriptDynamicRequire, expect: ["DP13"] },
  { id: "N44", label: "等待步骤只探测 HTTP 状态码（旧部署也 200 ⇒ 等到的是旧版本）", mutate: MUT.waitStepStatusOnly, expect: ["DP14"] },
  { id: "N45", label: "等待步骤的收尾不判红退出（静默继续 ⇒ 假绿）", mutate: MUT.waitStepSilentTimeout, expect: ["DP14"] },
  { id: "N46", label: "等待步骤排在核查步骤之后（顺序反了 ⇒ 等于没等）", mutate: MUT.waitStepAfterCheck, expect: ["DP14"] },
  { id: "N47", label: "核查步骤整个被删掉（线上核查静默停摆）", mutate: MUT.liveCheckRemoved, expect: ["DP14"] },
  { id: "N49", label: "等待步骤拿产物跟产物比构建标记（标记不去线上取 ⇒ 恒等 ⇒ 假绿）", mutate: MUT.waitComparesArtifactToItself, expect: ["DP14"] },
  { id: "N50", label: "等待步骤只有失败出口（没有 exit 0）", mutate: MUT.waitNoSuccessExit, expect: ["DP14"] },
  { id: "N51", label: "核查步骤带 if: false（这一步永远不执行）", mutate: MUT.liveCheckNeverRuns, expect: ["DP14"] },
  { id: "N52", label: "核查步骤带 continue-on-error: true（失败被吞）", mutate: MUT.liveCheckSwallowsFailure, expect: ["DP14"] },
  { id: "N53", label: "触发器里多一个 pull_request（不在允许集里）", mutate: MUT.triggerPullRequest, expect: ["DP15"] },
  { id: "N54", label: "触发器里多一个 pull_request_target（危险事件类型）", mutate: MUT.triggerPullRequestTarget, expect: ["DP15"] },
  { id: "N55", label: "触发器里多一个 workflow_run（危险事件类型）", mutate: MUT.triggerWorkflowRun, expect: ["DP15"] },
  { id: "N56", label: "另加一份带危险触发器的工作流（扫的是全部工作流，不只是 deploy.yml）", mutate: MUT.secondWorkflowDangerous, expect: ["DP15"] },
  { id: "N57", label: "另加一份 on: 段读不出来的工作流（判不了 ⇒ 必须判红）", mutate: MUT.secondWorkflowUnparsable, expect: ["DP15"] },
  { id: "N59", label: "必须判绿：注释里提到 pull_request_target（注释不是事件名）", mutate: MUT.triggerCommentOnly, expect: null },
  { id: "N60", label: "必须判绿：另一份工作流用流式写法 on: [push, workflow_dispatch]", mutate: MUT.secondWorkflowFlowStyle, expect: null },
  { id: "N61", label: "顶层 permissions 写成标量 write-all（官方合法写法 ⇒ 不能逃过）", mutate: MUT.topLevelWriteAll, expect: ["DP6"] },
  { id: "N62", label: "build job 拿到 contents: write（跑仓内代码的 job 持写权限）", mutate: MUT.buildJobWrite, expect: ["DP16"] },
  { id: "N63", label: "verify-live job 拿到 id-token: write（能铸 OIDC JWT 却不执行部署）", mutate: MUT.verifyLiveJobWrite, expect: ["DP16"] },
  { id: "N64", label: "deploy job 拿到 pages/id-token 之外的写权限（超出需要）", mutate: MUT.deployJobExtraWrite, expect: ["DP16"] },
  { id: "N65", label: "build job 的 permissions 写成标量 write-all（标量同样是全量写）", mutate: MUT.buildJobWriteAll, expect: ["DP16"] },
  { id: "N66", label: "build job 的 permissions 写成读不懂的形状（判不了 ⇒ 必须判红）", mutate: MUT.buildJobUnreadable, expect: ["DP16"] },
  { id: "N67", label: "必须判绿：顶层 permissions 写成标量 read-all（官方合法：全部作用域只读）", mutate: MUT.topLevelReadAll, expect: null },
  { id: "N68", label: "必须判绿：deploy job 的 permissions 改成流式写法 {contents: read, …}", mutate: MUT.deployJobFlowPermissions, expect: null },
  { id: "N69", label: "顶层 permissions 写成读不懂的形状（判不了 ⇒ 必须判红）", mutate: MUT.topLevelUnreadable, expect: ["DP6"] },
  { id: "N72", label: "另加一份工作流，它的 job 持写权限（扫的是全部工作流，不只是 deploy.yml）", mutate: MUT.secondWorkflowJobWrite, expect: ["DP16"] },
  { id: "N73", label: "另加一份工作流、顶层 permissions: write-all（顶层只对一份工作流设防＝漏）", mutate: MUT.secondWorkflowTopLevelWriteAll, expect: ["DP6"] },
  { id: "N74", label: "另加一份工作流、顶层压根没写 permissions（顶层不写＝用仓库默认权限）", mutate: MUT.secondWorkflowNoTopLevelPermissions, expect: ["DP6"] },
  { id: "N75", label: "checkout 少了 persist-credentials: false（默认是 true ⇒ 凭据留在工作区）", mutate: MUT.checkoutNoPersist, expect: ["DP17"] },
  { id: "N76", label: "persist-credentials 显式写 true（一样把凭据留在工作区）", mutate: MUT.checkoutPersistTrue, expect: ["DP17"] },
  { id: "N77", label: "persist-credentials 写成读不懂的形状（判不了 ⇒ 必须判红）", mutate: MUT.checkoutPersistUnknown, expect: ["DP17"] },
  { id: "N78", label: "另加一份工作流、它的 checkout 没写 persist-credentials（扫的是全部工作流）", mutate: MUT.secondWorkflowCheckoutNoPersist, expect: ["DP17"] },
  { id: "N79", label: "必须判绿：with 写成流式 {persist-credentials: false}（官方合法写法）", mutate: MUT.checkoutFlowWith, expect: null },
  { id: "N80", label: "timeout-minutes 写成 360（挡不住事的大数＝没有兜底）", mutate: MUT.timeoutTooBig, expect: ["DP9"] },
  { id: "N81", label: "timeout-minutes 的值读不出来（判不了 ⇒ 必须判红）", mutate: MUT.timeoutUnreadable, expect: ["DP9"] },
  { id: "N84", label: "核查 job 的 needs 改成 build（与部署 job 并行 ⇒ 没排在部署之后）", mutate: MUT.liveCheckNeedsBuild, expect: ["DP18"] },
  { id: "N85", label: "等待+核查两步整体挪进 build job（DP14 对这一档完全无感）", mutate: MUT.liveCheckIntoBuildJob, expect: ["DP18"] },
  { id: "N86", label: "核查 job 的 needs 写成读不懂的形状（判不了 ⇒ 必须判红）", mutate: MUT.liveCheckNeedsUnreadable, expect: ["DP18"] },
  { id: "N87", label: "必须判绿：核查 job 间接依赖部署 job（verify-live → gate → deploy）", mutate: MUT.liveCheckIndirectNeeds, expect: null },
  { id: "N89", label: "build job 的超时上限改到 5 分钟（兜不住链长自估的最坏耗时）", mutate: MUT.buildTimeoutTooSmall, expect: ["DP19"] },
  { id: "N90", label: "等待预算改回写死常数（不现读线上 TTL）", mutate: MUT.waitBudgetHardcoded, expect: ["DP20"] },
  { id: "N91", label: "package.json 读不出来（算不出链长 ⇒ 判不了 ⇒ 判红）", mutate: MUT.pkgMissing, expect: ["DP19"] },
  { id: "N94", label: "必须判绿：等待步骤把线上正文先存进变量、再提取构建标记（两行写法）", mutate: MUT.waitStampFromVariable, expect: null },
  { id: "N95", label: "等待预算的上限被调到比该 job 的 timeout 还大（job 会被杀掉 ⇒ 红因不可读）", mutate: MUT.waitBudgetCapTooBig, expect: ["DP21"] },
  { id: "N96", label: "等待预算没有上限（TTL 一涨，预算就可能超过 job 上限）", mutate: MUT.waitBudgetCapMissing, expect: ["DP21"] },
  { id: "N98", label: "strip 步骤整个没了（产物里的 AppleDouble 旁文件没人拦）", mutate: MUT.stripStepMissing, expect: ["DP22"] },
  { id: "N99", label: "strip 把失败吞掉（|| true ⇒ strip 失败也照常上传）", mutate: MUT.stripSwallowsFailure, expect: ["DP22"] },
  { id: "N100", label: "strip 之后的自证没了（命令跑过了 ≠ 真的删干净了）", mutate: MUT.stripAssertMissing, expect: ["DP23"] },
  { id: "N101", label: "必须判绿：自证用另一种等价写法（!= \"0\" 而不是 -ne 0）", mutate: MUT.stripAssertAltSpelling, expect: null },
  { id: "N104", label: "strip 被挪到上传之后（它清的是已经传上去的产物）", mutate: MUT.stripAfterUpload, expect: ["DP22"] },
];

/* ========== 四、判据级负对照 ========== */

/** 判据级负对照：卸掉某条判据后，对应夹具必须转绿。 */
const NEG_CASES = [
  { id: "N9", crit: "DP2", case: "N2", label: "卸掉 DP2" },
  { id: "N14", crit: "DP5", case: "N10", label: "卸掉 DP5" },
  { id: "N15", crit: "DP6", case: "N12", label: "卸掉 DP6" },
  { id: "N24", crit: "DP7", case: "N16", label: "卸掉 DP7" },
  { id: "N25", crit: "DP8", case: "N21", label: "卸掉 DP8" },
  { id: "N26", crit: "DP9", case: "N22", label: "卸掉 DP9" },
  { id: "N32", crit: "DP10", case: "N28", label: "卸掉 DP10" },
  { id: "N33", crit: "DP11", case: "N29", label: "卸掉 DP11" },
  { id: "N38", crit: "DP12", case: "N34", label: "卸掉 DP12" },
  { id: "N41", crit: "DP13", case: "N40", label: "卸掉 DP13" },
  { id: "N48", crit: "DP14", case: "N44", label: "卸掉 DP14" },
  { id: "N58", crit: "DP15", case: "N53", label: "卸掉 DP15" },
  { id: "N70", crit: "DP16", case: "N62", label: "卸掉 DP16" },
  { id: "N71", crit: "DP6", case: "N61", label: "卸掉 DP6（顶层标量那档）" },
  { id: "N82", crit: "DP17", case: "N75", label: "卸掉 DP17" },
  { id: "N83", crit: "DP9", case: "N80", label: "卸掉 DP9（超时上限那档）" },
  { id: "N88", crit: "DP18", case: "N84", label: "卸掉 DP18" },
  { id: "N92", crit: "DP19", case: "N89", label: "卸掉 DP19" },
  { id: "N93", crit: "DP20", case: "N90", label: "卸掉 DP20" },
  { id: "N97", crit: "DP21", case: "N95", label: "卸掉 DP21" },
  { id: "N102", crit: "DP22", case: "N98", label: "卸掉 DP22" },
  { id: "N103", crit: "DP23", case: "N100", label: "卸掉 DP23" },
];

/** 在门禁副本里卸掉某条判据：给它每一条 fail() 调用**同行**加 `if (false) ` 前缀。 */
function unloadCriterion(src, calls, crit) {
  const targets = calls.filter((c) => c.crit === crit);
  let out = src;
  for (const t of targets.slice().reverse()) {
    out = out.slice(0, t.index) + "if (false) " + out.slice(t.index);
  }
  return { src: out, count: targets.length };
}

/* ========== 执行 ========== */

let failed = 0;
const ok = (msg) => console.log(`  ✓ ${msg}`);
const bad = (msg) => {
  console.log(`  ✗ ${msg}`);
  failed += 1;
};

const gateSrc = fs.readFileSync(GATE, "utf8");
const calls = scanFailCalls(gateSrc);
const seenCauses = new Set();
const seenCriteria = new Set();

/** 仓库真源（门禁 + 两份活文档 + package.json）的整体指纹：自测前后必须一致。 */
function repoDigest() {
  const h = crypto.createHash("sha256");
  for (const p of [
    GATE,
    path.join(ROOT, "README.md"),
    path.join(ROOT, "docs", "DEPLOY.md"),
    path.join(ROOT, "package.json"),
    path.join(ROOT, ".github", "dependabot.yml"),
  ]) {
    h.update(p).update(fs.existsSync(p) ? fs.readFileSync(p) : "<missing>");
  }
  return h.digest("hex");
}
const REAL_DIGEST = repoDigest();

/** 跑一档注入并核对：判红/判绿、门禁确实跑到自己的结论、归属纯净、判据集合恰为。 */
function checkCase(spec, fixtureDir, gatePath) {
  const r = runGate(gatePath, fixtureDir);
  const a = attribute(r.out);
  if (a.impure) {
    bad(`${spec.id} ${spec.label} → 有红因无法唯一归类（匹配到 ${a.impure.owners.length} 条归属）：${a.impure.line.trim().slice(0, 90)}`);
    return;
  }
  if (spec.expect === null) {
    if (r.code !== 0 || !r.out.includes("发布落点门禁通过")) {
      bad(`${spec.id} ${spec.label} → 期望判绿（exit 0），实测 exit ${r.code}`);
      console.log(r.out.split("\n").filter((l) => l.includes("✗")).join("\n"));
      return;
    }
    if (a.rows.length !== 0) {
      bad(`${spec.id} ${spec.label} → 判绿但仍有 ${a.rows.length} 条红因`);
      return;
    }
    ok(`${spec.id} ${spec.label} → 判绿 exit 0，零红因`);
    return;
  }
  if (r.code !== 1 || !r.out.includes("发布落点门禁未通过")) {
    bad(`${spec.id} ${spec.label} → 期望门禁自己报红（exit 1），实测 exit ${r.code}（非 1 说明门禁崩了，不是判红）`);
    console.log(r.out.split("\n").slice(0, 4).join("\n"));
    return;
  }
  if (a.crits.join(",") !== spec.expect.join(",")) {
    bad(`${spec.id} ${spec.label} → 判据集合应为恰为 {${spec.expect.join(", ")}}，实测 {${a.crits.join(", ") || "空"}}`);
    console.log(a.rows.map((x) => x.line.trim().slice(0, 110)).join("\n"));
    return;
  }
  for (const row of a.rows) seenCauses.add(row.owners[0].id);
  for (const c of a.crits) seenCriteria.add(c);
  ok(`${spec.id} ${spec.label} → 判红 exit 1，判据集合恰为 {${a.crits.join(", ")}}，红因 ${a.rows.length} 条`);
}

console.log("发布落点门禁 · 自测（四件套）：\n");

/* ---- 一、红因归属表 ---- */
console.log("一、红因归属表");
{
  const bads = [];
  for (let a = 0; a < CAUSES.length; a++) {
    for (let b = 0; b < CAUSES.length; b++) {
      if (a !== b && CAUSES[a].frag.includes(CAUSES[b].frag)) bads.push(`${CAUSES[a].id}⊃${CAUSES[b].id}`);
    }
  }
  if (bads.length) bad(`文案片段互不包含：${bads.join("、")}`);
  else ok(`${CAUSES.length} 条红因归属登记（${CAUSES.map((c) => c.id).join(" / ")}），文案片段互不包含`);

  const orphan = CAUSES.filter((c) => !CRITERIA.includes(c.crit));
  if (orphan.length) bad(`归属里有不在静态清单里的判据：${orphan.map((c) => c.id).join("、")}`);
  else ok(`每条归属的判据都在静态清单 ${JSON.stringify(CRITERIA)} 内`);

  const noCause = CRITERIA.filter((c) => !CAUSES.some((x) => x.crit === c));
  if (noCause.length) bad(`静态清单里的判据没有红因归属：${noCause.join("、")}`);
  else ok("静态清单里的每条判据都至少有一条红因归属");
}

/* ---- 二、覆盖度自证（先做，因为注入档要用它校验） ---- */
console.log("\n二、覆盖度自证");
{
  const owners = calls.map((c) => CAUSES.filter((x) => c.literal.includes(x.frag)));
  const multi = owners.map((o, i) => ({ i, o })).filter((x) => x.o.length !== 1);
  if (multi.length) {
    bad(`有 ${multi.length} 个 fail() 调用点没能唯一归属：${multi.map((m) => m.i).join(", ")}`);
  } else {
    ok(`门禁的 ${calls.length} 个 fail() 调用点逐个唯一归属（双向对齐）`);
  }

  if (calls.length !== CAUSES.length) {
    bad(`门禁 fail() 调用点数 ${calls.length} != 归属表 ${CAUSES.length} 条`);
  } else {
    ok(`调用点数 ${calls.length} == 归属表条数 ${CAUSES.length}`);
  }
  const claimed = owners.map((o) => (o.length === 1 ? o[0].id : ""));
  const dup = claimed.filter((id) => id && claimed.filter((x) => x === id).length > 1);
  if (dup.length) bad(`有归属认领了多个调用点：${[...new Set(dup)].join("、")}`);
  else ok("每条归属恰好认领一个调用点（无遗漏、无多领）");

  const critSet = [...new Set(calls.map((c) => c.crit).filter(Boolean))].sort();
  if (critSet.join(",") !== [...CRITERIA].sort().join(",")) {
    bad(`门禁解析出的判据集合 {${critSet.join(", ")}} != 静态清单 {${CRITERIA.join(", ")}}`);
  } else {
    ok(`门禁解析出的判据集合 {${critSet.join(", ")}} == 静态清单`);
  }
  const critMismatch = calls.filter((c, i) => owners[i].length === 1 && owners[i][0].crit !== c.crit);
  if (critMismatch.length) bad(`有调用点解析出的判据号与归属登记不一致：${critMismatch.length} 处`);
  else ok("每个调用点解析出的判据号与归属登记一致");
}

/* ---- 三、注入档 ---- */
console.log("\n三、注入档");
const fixtures = {};
for (const spec of CASES) {
  let dir;
  try {
    dir = buildFixture(spec.mutate);
  } catch (e) {
    bad(`${spec.id} ${spec.label} → 注入本身坏了：${e.message}`);
    continue;
  }
  fixtures[spec.id] = dir;
  checkCase(spec, dir, GATE);
}

/* ---- 四、判据级负对照 ---- */
console.log("\n四、判据级负对照");
{
  /* 卸掉 DP2：N2 夹具（远端存在但指向别的仓库）必须转绿 ⇒ 证明那条红确实是 DP2 判出来的。 */
  for (const nc of NEG_CASES) {
    const targets = calls.filter((c) => c.crit === nc.crit);
    if (targets.length === 0) {
      bad(`${nc.id} → 门禁里找不到判据 ${nc.crit} 的 fail() 调用`);
      continue;
    }
    const patched = unloadCriterion(gateSrc, calls, nc.crit);
    const beforeLines = gateSrc.split("\n");
    const afterLines = patched.src.split("\n");
    if (beforeLines.length !== afterLines.length) {
      bad(`${nc.id} → 卸判据改变了行数（${beforeLines.length} → ${afterLines.length}）`);
      continue;
    }
    const diff = beforeLines.filter((l, i) => l !== afterLines[i]).length;
    if (diff !== patched.count) {
      bad(`${nc.id} → 差异行数 ${diff} != 该判据的 fail() 调用数 ${patched.count}`);
      continue;
    }
    const gateDir = fs.mkdtempSync(path.join(tmp, "gate-"));
    const mirror = path.join(gateDir, "check-deploy-target.cjs");
    fs.writeFileSync(mirror, patched.src);
    const base = runGate(GATE, fixtures[nc.case]);
    const baseAttr = attribute(base.out);
    if (baseAttr.crits.join(",") !== nc.crit) {
      bad(
        `${nc.id} → 基线 ${nc.case} 的判据集合应为恰为 {${nc.crit}}，` +
          `实测 {${baseAttr.crits.join(", ") || "空"}}`
      );
      continue;
    }
    const r = runGate(mirror, fixtures[nc.case]);
    const a = attribute(r.out);
    if (r.code !== 0 || !r.out.includes("发布落点门禁通过")) {
      bad(`${nc.id} → 卸掉 ${nc.crit} 后 ${nc.case} 夹具必须转绿（exit 0），实测 exit ${r.code}`);
      console.log(r.out.split("\n").filter((l) => l.includes("✗")).join("\n"));
    } else if (a.rows.length !== 0) {
      bad(`${nc.id} → 卸掉 ${nc.crit} 后 ${nc.case} 夹具判绿但仍有 ${a.rows.length} 条红因`);
    } else {
      ok(
        `${nc.id} 卸掉 ${nc.crit}（${patched.count} 处 fail() 调用，差异 ${diff} 行，行数不变）→ ` +
          `基线 {${nc.crit}} ⇒ 同一夹具转绿，零红因`
      );
    }
  }
}

/* ---- 五、防「自证闭环」：基线表被降级时，底线表仍必须判红 ---- */
console.log("\n五、防「自证闭环」");
{
  /* 模拟「有人同时把工作流与基线表降级到 node20 时代的 checkout v4」：
     这时门禁里的基线表自己就写着 v4 ⇒ 若只有基线表，版本判出来是 v4 ⇒ 绿灯。
     底线表（checkout ≥ v5）必须独立把它抓出来。 */
  const downgraded = replaceOnce(
    gateSrc,
    `  "actions/checkout": {
    tag: "v7",
    sha: "3d3c42e5aac5ba805825da76410c181273ba90b1",
  },`,
    `  "actions/checkout": {
    tag: "v4",
    sha: "11d5960a326750d5838078e36cf38b85af677262",
  },`
  );
  const gateDir = fs.mkdtempSync(path.join(tmp, "gate-downgrade-"));
  const mirror = path.join(gateDir, "check-deploy-target.cjs");
  fs.writeFileSync(mirror, downgraded);
  /* 夹具也要降到 v4（与基线表一致）—— 只有这样才走得进「基线表自己低于底线」那条路。 */
  const fixture = buildFixture(MUT.actionNode20);
  const r = runGate(mirror, fixture);
  const a = attribute(r.out);
  if (r.code !== 1) {
    bad(`N27 → 基线表被降级到 v4 后必须判红（exit 1），实测 exit ${r.code} —— 底线表没抓住`);
  } else if (a.crits.join(",") !== "DP7") {
    bad(`N27 → 判据集合应为恰为 {DP7}，实测 {${a.crits.join(", ") || "空"}}`);
  } else if (!a.rows.some((x) => x.line.includes("运行时低于 node24 底线"))) {
    bad(`N27 → 红因必须点名「运行时低于 node24 底线」，实测：${a.rows.map((x) => x.line.trim().slice(0, 100)).join(" / ")}`);
  } else {
    ok(
      `N27 工作流与基线表**同时**降到 checkout v4（node20）→ 底线表（checkout ≥ v5）仍判红：` +
        `判据集合恰为 {DP7}，红因点名「运行时低于 node24 底线」`
    );
  }
}

/* ---- 每条红因、每条判据都至少一档判红 ---- */
{
  const noCase = CAUSES.filter((c) => !seenCauses.has(c.id)).map((c) => c.id);
  if (noCase.length) bad(`这些红因没有任何一档判红（等于不可证）：${noCase.join("、")}`);
  else ok(`每条红因都至少一档判红（${seenCauses.size}/${CAUSES.length}）`);
  const noCrit = CRITERIA.filter((c) => !seenCriteria.has(c));
  if (noCrit.length) bad(`这些判据没有任何一档判红：${noCrit.join("、")}`);
  else ok(`每条判据都至少一档判红（${seenCriteria.size}/${CRITERIA.length}）`);
}

/* ---- 仓库真源一个字节没动 ---- */
{
  const after = repoDigest();
  if (after !== REAL_DIGEST) {
    bad("自测期间仓库真源被改动了 —— 注入必须只在 /tmp 副本上做");
  } else {
    ok(`仓库真源指纹前后一致（${REAL_DIGEST.slice(0, 16)}…）—— 注入全程只在临时副本上做`);
  }
}

console.log("");
if (failed) {
  console.log(`发布落点门禁自测失败：${failed} 项断言未通过。`);
  process.exit(1);
}
console.log("发布落点门禁自测全部通过。");
