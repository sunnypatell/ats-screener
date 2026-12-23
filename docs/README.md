# ATS Screener docs

The documentation site, built with [Starlight](https://starlight.astro.build). It is served under `/docs` of the main app.

Run `pnpm install` at the repo root once first, the docs build stops without the tsconfig it generates. Then:

```bash
cd docs
pnpm install
pnpm dev        # http://localhost:4321/docs
```

From the repo root, `pnpm build:docs` builds the site into `static/docs`, where the app serves it from. `pnpm build` runs that step for you.

Pages live in `src/content/docs/`. The sidebar is listed by hand in `astro.config.mjs`, so a new page needs an entry there. A page with math also needs the KaTeX stylesheet in its frontmatter, see `src/content/docs/scoring/methodology.md`.
