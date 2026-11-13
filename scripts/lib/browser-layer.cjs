/**
 * 浏览器层失败的识别与「本档不成立」的裁决 —— 缺陷 **D135** 的修法（共享层）。
 *
 * 为什么要有这个共享库：
 *   窄屏溢出门禁（scripts/check-overflow.cjs）里有 **BR3「浏览器层失败有专属红因」**
 *   （D109 立的）：浏览器起不来 / 连不上 / 页面加载失败 / 等不到回音 ⇒
 *   红因**点名「浏览器层」**，并明说「本次**一次测量都没做成** ⇒ 这一轮**没有关于页面的任何结论**」。
 *
 *   而它的两份夹具自测（test-overflow-targets.cjs / test-overflow-anchors.cjs）
 *   **没有对应的容错** ⇒ 浏览器层一旦失败，那一次跑出来的红因里**一条都不带目标判据**
 *   ⇒ 自测于是报出一堆**误导性**的红（读起来像「触点判据坏了」/「AN3 自证坏了」），
 *   而真正的信息（浏览器层失败）被藏起来 ⇒ **失败方式不可读**。
 *
 *   两份自测各写一份识别逻辑 ⇒ 迟早走样 ⇒ 识别规则**收口到这一个文件**，
 *   两份自测都从它取（与本仓其它"同一口径只留一处"的做法同族）。
 *
 * ⚠️ 识别的是**红因文本**，不是"退出码"——
 *   浏览器层失败与"页面真的越界"**都是 exit 1**，光看退出码分不开。
 *   门禁那一侧已经用**专属措辞**把两者分开了（D109 的 BR3），
 *   这里认的就是那套措辞 ⇒ 措辞被改时这里会跟着失效 ⇒
 *   门禁里 BR3 那句话的措辞**同时**被这两份自测的档位 T6 / A8 守着。
 *
 * ⚠️ 诚实边界（写清楚才算数）：
 *   · 识别的是**已知的几种浏览器层失败措辞**；门禁若新增一种失败形态而忘了加标记，
 *     这里会认不出来 ⇒ 那一次仍会报成误导性的红 ⇒
 *     **加标记这件事本身**由 T6 / A8 那两档（注入一次真实的 BR3 失败）守着。
 *   · "找不到可用的 Chrome" 与 "CHROME_PATH 指向的浏览器不存在" 这两条**不是** BR3
 *     （它们走的是「找不到浏览器」分支，还没进浏览器层），
 *     但它们同样是**测量没做成** ⇒ 同样按 skip 处理，否则就是同一族假红。
 */
"use strict";

/**
 * 浏览器层失败的措辞标记。
 * ⚠️ 顺序有意义：先认「专属红因」，再认「分支失败」——
 *   一份输出可能同时含好几条，先命中的那条是**最具体**的。
 */
const BROWSER_LAYER_MARKERS = [
  { label: "BR3 浏览器层专属红因", re: /BR3\s*浏览器层/ },
  { label: "浏览器层失败", re: /浏览器层失败/ },
  { label: "找不到可用的 Chrome / Chromium", re: /找不到可用的 Chrome/ },
  { label: "CHROME_PATH 指向的浏览器不存在", re: /CHROME_PATH\s*指向的浏览器不存在/ },
  { label: "当前 Node 没有全局 WebSocket", re: /没有全局 WebSocket/ },
];

/**
 * 在一段门禁输出里找出浏览器层失败的标记。
 * @param {string} out 门禁的 stdout + stderr
 * @returns {string|null} 命中的标记说明；没命中返回 null
 */
function detectBrowserLayerFailure(out) {
  const text = String(out == null ? "" : out);
  for (const m of BROWSER_LAYER_MARKERS) {
    if (m.re.test(text)) return m.label;
  }
  return null;
}

/** 这次门禁跑是不是**浏览器层失败**（测量没做成）。 */
function isBrowserLayerFailure(out) {
  return detectBrowserLayerFailure(out) !== null;
}

/**
 * 裁决一次门禁跑的结论。
 * @param {{code:number,out:string}} run
 * @returns {{kind:"skip",reason:string}|{kind:"measured",code:number,out:string}}
 *   kind === "skip" ⇒ 测量没做成 ⇒ **这一档不成立**（不是判据坏了）。
 */
function judgeGateRun(run) {
  const reason = detectBrowserLayerFailure(run && run.out);
  if (reason) return { kind: "skip", reason };
  return { kind: "measured", code: run ? run.code : null, out: run ? run.out : "" };
}

module.exports = {
  BROWSER_LAYER_MARKERS,
  detectBrowserLayerFailure,
  isBrowserLayerFailure,
  judgeGateRun,
};
