/* paper-reader/main.js · entry orchestrator */

export async function initPaperReader(opts = {}) {
  if (!opts.paperRoot) return;

  if (opts.annotationsUrl) {
    const [tocMod, annoResult] = await Promise.all([
      import("./toc.js"),
      Promise.all([import("./annotations.js"), import("./highlight.js")]).catch((err) => {
        // eslint-disable-next-line no-console
        console.warn("[paper-reader] annotations disabled:", err);
        return null;
      }),
    ]);
    tocMod.init(opts);
    if (annoResult) {
      const [annos, highlightMod] = annoResult;
      try {
        const built = await annos.init(opts);
        highlightMod.init({ ...opts, ...built });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn("[paper-reader] annotations disabled:", err);
      }
    }
  } else {
    const tocMod = await import("./toc.js");
    tocMod.init(opts);
  }
}

export default { initPaperReader };
