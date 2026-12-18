# MeteoHub

**Yihang Lyu（吕亦航）** 的个人学术主页与技术笔记站点，基于 **Eleventy (v3)** 构建，部署在用户站仓库 `oldsixxiaolv.github.io`（自定义域名 `https://github.lvyihang.top`）。

- **定位**：学术主页 + 论文精读（双栏批注 + 数据集/胶囊引用）+ 技术笔记 + 研究数据可视化（华北极端降水内联 SVG）。
- **设计原则**：纯静态零后端、挂载无关相对路径（除 GitHub Pages 404 页使用根绝对路径）、学术元数据完备（Google Scholar `citation_*` / Schema.org JSON-LD / BibTeX / RIS / `CITATION.cff` / RSS 2.0）。

---

## 站点路由与对外出口

| 路径 | 用途 |
| --- | --- |
| `/` | 学术主页（作者简介、代表论文、华北极端降水图、近期笔记） |
| `/papers/` | 论文列表与 BibTeX / RIS 批量导出入口 |
| `/papers/<slug>/` | 论文精读页（双栏原文 + 12 条批注 + 数据集文件清单与 MD5 + BibTeX/RIS 复制） |
| `/blog/` | 技术笔记列表 |
| `/blog/<slug>/` | 技术笔记正文页 |
| `/about/` | 学术履历、教育背景、技能清单与联系方式 |
| `/publications.bib` / `/publications.ris` | 全站论文与产出物引用导出（Zotero / EndNote / biblatex） |
| `/feed.xml` | RSS 2.0 订阅源（论文 + 技术笔记） |
| `/sitemap.xml` / `/robots.txt` | 站点地图（基于 git 依赖闭包 `lastmod`）与爬虫说明 |
| `CITATION.cff` | 仓库级软件/站点引用元数据 |

---

## 本地运行与常用命令

需要 **Node.js ≥ 22**（`package.json` 声明 `"node": ">=22"`，浏览器溢出检测使用 Node 22 内置 WebSocket）。

```bash
npm ci
npm run serve        # 本地开发预览（输出到 _site_dev/，端口 8080）
npm run build:fast   # 快速构建 + 43 项静态生产门禁（跳过浏览器溢出检测，~3–5s）
npm run build        # 完整生产构建 + 全量门禁（含 Chrome 多档溢出检测，~25s）
```

| 命令 | 说明 |
| --- | --- |
| `npm run build` | `eleventy && node scripts/run-checks.cjs` — CI 与发布前完整构建与验收 |
| `npm run build:fast` | `eleventy && node scripts/run-checks.cjs --no-browser` — 日常开发快速验收 |
| `npm run serve` | 启动 Eleventy 开发服务器（`http://localhost:8080`） |
| `npm test` | 按需运行核心门禁自测（支持关键字过滤，如 `npm test -- jsonld`） |
| `npm run check` / `npm run check:fast` | 对现有 `_site/` 单独跑全量或静态门禁 |
| `npm run check:overflow` | 单独运行真实 Chrome 7 档视口横向溢出检测 |
| `npm run check:live` | 线上站点核查（对比线上实际字节与 `_site/`，CI 部署后自动执行） |
| `npm run check:dep-audit` | 联网依赖漏洞审计（针对 npm 官方源） |
| `npm run check:citation-authority-refresh` | 刷新 Crossref / DataCite 权威引文快照 |
| `npm run gen:citation-cff` | 根据 `src/_data/site.js` 重新生成 `CITATION.cff` |

---

## 目录结构

```text
MeteoHub/
├── eleventy.config.js          # Eleventy 入口配置（passthrough、CSS 合并、collections）
├── src/
│   ├── _lib/                   # 纯函数模块：filters.cjs / citations.cjs / jsonld.cjs
│   ├── _data/                  # 唯一真源：site.js / extremePrecip.json
│   ├── _includes/              # Nunjucks 布局与组件（base / paper / detail / partials）
│   ├── assets/                 # CSS / JS / 图片 / 字体
│   ├── content/                # 论文（papers/）、笔记（blog/）、about.md
│   └── *.njk                   # 顶层页面与 feed / sitemap / robots / bib / ris 模板
├── scripts/
│   ├── run-checks.cjs          # 统一生产门禁调度器（并发静态检查 + 浏览器溢出检测）
│   ├── run-tests.cjs           # 按需门禁自测运行器（npm test）
│   ├── verify-site.cjs         # 站点产物全量验收（链接、JSON-LD、BibTeX/RIS、MD5、sitemap）
│   ├── check-*.cjs             # 学术引用、无障碍、安全、图片/CSS/JS、线上核查门禁
│   └── lib/                    # 共享构建与门禁工具（page-deps / chart-svg / identity / doi-links）
├── docs/                       # 设计与部署说明（历史过程日志归档于 docs/archive/）
└── .github/workflows/deploy.yml # GitHub Pages 自动构建、部署与线上核查流水线
```

---

## 新增内容

1. **新增技术笔记**：在 `src/content/blog/<slug>/index.md` 创建文章，填写 `title`、`date`、`description`、`excerpt` 与主题 `tags`（`layout`、`permalink`、`tags: ["blog"]` 由 `blog.11tydata.cjs` 自动注入；标 `draft: true` 不会发布）。
2. **新增论文与精读**：先在 `src/_data/site.js` 的 `publications` 中登记完整元数据，再在 `src/content/papers/<slug>/paper.md` 创建正文（用 `pubKey` 关联），可选同目录放置 `annotations.json` 与封面图；运行 `npm run gen:citation-cff` 同步 `CITATION.cff`。

---

## 部署与线上核查

发布仓库：`oldsixxiaolv/oldsixxiaolv.github.io`（GitHub Pages Actions 工作流 `.github/workflows/deploy.yml`）。推送至 `main` 即触发 `build → deploy → verify-live`：

```bash
git push origin main
```

部署完成后，`verify-live` job 会等待 CDN 切换至本次构建标记（`robots.txt` 中的 `# generated-at`），随后运行 `node scripts/check-live-site.cjs` 核对线上路由、canonical/og 口径、sitemap、feed、HSTS 响应头及产物逐字节一致性。详细部署与域名说明见 [docs/DEPLOY.md](docs/DEPLOY.md)。
