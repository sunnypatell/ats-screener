---
title: Deployment
description: Deploy ATS Screener to Vercel, Netlify, or other platforms.
---

ATS Screener is designed for Vercel but works on any platform that supports SvelteKit.

## Vercel (Recommended)

The project is pre-configured with `@sveltejs/adapter-vercel`.

```bash
# install Vercel CLI
pnpm add -g vercel

# deploy
vercel --prod
```

### Set Environment Variables

In the Vercel dashboard:

1. Go to your project > **Settings** > **Environment Variables**
2. Add your API keys:
   - `GEMINI_API_KEY` (recommended, or `GROQ_API_KEY`)
   - `GROQ_API_KEY` (recommended fallback)
3. Add your Firebase config (all `PUBLIC_FIREBASE_*` variables from `.env.example`)

:::tip
Environment variables set in the Vercel dashboard are encrypted at rest and never exposed to the client. Server-side keys (like `GEMINI_API_KEY`) are only accessible in `+server.ts` files. `PUBLIC_` prefixed variables are available client-side.
:::

## Netlify

```bash
# install the adapter (newer majors need SvelteKit 3)
pnpm add -D @sveltejs/adapter-netlify@6

# update svelte.config.js to use adapter-netlify

# deploy via Netlify CLI or Git integration
```

## Docker

The image runs a plain Node server, so swap the adapter first:

```bash
# version 6 needs SvelteKit 3
pnpm add -D @sveltejs/adapter-node@5

# update svelte.config.js to import @sveltejs/adapter-node
```

Then build with this `Dockerfile`. The `.dockerignore` in the repo keeps `node_modules`, `.git` and your `.env` files out of the image.

```dockerfile
FROM node:24-slim AS base
RUN npm i -g pnpm@10

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build
RUN pnpm prune --prod --ignore-scripts

FROM node:24-slim
WORKDIR /app
COPY --from=base /app/build ./build
COPY --from=base /app/node_modules ./node_modules
COPY --from=base /app/package.json .

EXPOSE 3000
CMD ["node", "build"]
```

:::note
Set environment variables via your container orchestrator (Docker Compose, Kubernetes, etc.). None are needed at build time.

When people open the app over plain HTTP, without a TLS proxy, also set `ORIGIN` to the exact address they use, for example `ORIGIN=http://ats.corp.example.com:3000`. Without it the Active Directory sign-in form is rejected.
:::

### Behind a reverse proxy

The rate limits and the Active Directory lockout count attempts per client address. Behind nginx, Caddy, Traefik or a load balancer, the Node server only sees the proxy's address, so tell it which header carries the real one:

```bash
ADDRESS_HEADER=x-forwarded-for
# only with more than one proxy in front: how many there are
XFF_DEPTH=2
```

Without it, all visitors share one limit of 10 scans a minute.

:::caution
Set `ADDRESS_HEADER` only when the app can be reached solely through the proxy. A client that connects directly could otherwise send the header itself and get a new limit with every request.
:::

## Custom Domain

After deploying to Vercel:

1. Go to your project's **Settings** > **Domains**
2. Add your domain
3. Follow the DNS instructions
4. SSL is automatic

---

## Attribution

ATS Screener is MIT licensed. You're free to self-host, fork, and modify it. The MIT license requires that the original copyright notice and `LICENSE` file remain intact in your copy of the source code.

Beyond the license, this project has a strong community expectation around visible attribution. If you deploy a public instance or build a product on top of ATS Screener, you are expected to include a visible credit in your site's footer linking back to the [original project](https://ats-screener.vercel.app) and [repository](https://github.com/sunnypatell/ats-screener) and crediting [Sunny Patel](https://sunnypatel.net) as the creator.

Something like: `Built on ATS Screener by Sunny Patel`

This is a solo-built project by a student developer who chose to open source it so others could learn from it and use it freely. Respecting that by keeping attribution visible is how open source communities stay healthy. Forks that strip credit and present the work as entirely their own will not receive support, contributions, or upstream updates from this project. Removing attribution and passing it off as your own work isn't cool.
