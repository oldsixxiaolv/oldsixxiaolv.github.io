/* main.js · entry: theme + reveal motion + copy buttons */
import "./theme.js";

// Reveal content as it enters the viewport without hiding it when JS is unavailable.
(function initReveal() {
  const nodes = [...document.querySelectorAll("[data-reveal]")];
  if (!nodes.length) return;

  // Keep the static page visible until the enhancement is ready.
  document.documentElement.classList.add("motion-ready");
  nodes.forEach((node) => {
    const delay = Math.min(Number(node.dataset.revealDelay || 0), 160);
    node.style.setProperty("--reveal-delay", `${delay}ms`);
    node.classList.add("reveal");
  });

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
    nodes.forEach((node) => node.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver((entries, instance) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      instance.unobserve(entry.target);
    });
  }, { threshold: 0.08, rootMargin: "0px 0px -4%" });

  const vh = window.innerHeight || document.documentElement.clientHeight;
  nodes.forEach((node) => {
    if (node.getBoundingClientRect().top < vh * 0.95) {
      requestAnimationFrame(() => node.classList.add("is-visible"));
    } else {
      observer.observe(node);
    }
  });
})();

/* Copy-to-clipboard for [data-copy-target] blocks.
 *
 * 访客到论文页最常做的事就是"复制这条 BibTeX"。不引第三方库：
 * navigator.clipboard 在 https / localhost 下可用，失败时回退到
 * 选中文本 + execCommand（老浏览器兜底），再失败就什么都不做——
 * 按钮只是提示文案变了，功能本身不依赖它。
 *
 * 无 JS 时 <pre> 里的 BibTeX 仍然完整可见、可手动选中复制，
 * 所以这个增强是纯增量，不是必需项。
 */
(function initCopyButtons() {
  const buttons = [...document.querySelectorAll("[data-copy-target]")];
  if (!buttons.length) return;

  const sourceOf = (btn) => {
    const id = btn.dataset.copyTarget;
    const el = id ? document.getElementById(id) : null;
    if (el) return el;
    // 按钮本身带 data-copy-source 时，复制同级 pre。
    const sel = btn.dataset.copySource;
    return sel ? btn.querySelector(sel) || document.querySelector(sel) : null;
  };

  const flash = (btn, msg, ok) => {
    const original = btn.dataset.copyLabel || btn.textContent;
    btn.dataset.copyLabel = original;
    btn.textContent = msg;
    btn.disabled = true;
    if (ok) btn.classList.add("is-copied");
    setTimeout(() => {
      btn.textContent = original;
      btn.disabled = false;
      btn.classList.remove("is-copied");
    }, 1800);
  };

  buttons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const src = sourceOf(btn);
      if (!src) return;
      const text = src.textContent.trim();

      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
        }
        flash(btn, "Copied", true);
      } catch (err) {
        flash(btn, "Copy failed", false);
      }
    });
  });
})();

/* Expand [data-print-open] disclosures before printing and restore afterwards. */
(function initPrintDisclosures() {
  let reopened = [];
  window.addEventListener("beforeprint", () => {
    reopened = [];
    document.querySelectorAll("details[data-print-open]").forEach((el) => {
      if (!el.open) {
        el.open = true;
        reopened.push(el);
      }
    });
  });
  window.addEventListener("afterprint", () => {
    reopened.forEach((el) => { el.open = false; });
    reopened = [];
  });
})();
