---
title: Setup Guide
description: How to run your own instance of ATS Screener.
---

ATS Screener can be self-hosted for free. You'll need at least one LLM provider: a free API key or a local Ollama.

## Prerequisites

- **Node.js** 22.13+ or 24 ([Node 20 reached end-of-life on 2026-04-30](https://github.com/nodejs/release#end-of-life-releases); Node 26 is not supported yet, `pnpm install` refuses it)
- **pnpm** 10+ (package manager)
- A free API key from [Google AI Studio](https://aistudio.google.com/apikey) (recommended), or a [local Ollama](/docs/self-hosting/configuration/#running-locally-with-ollama)

## Installation

```bash
# clone the repo
git clone https://github.com/sunnypatell/ats-screener.git
cd ats-screener

# install dependencies
pnpm install

# copy environment template
cp .env.example .env
```

## Get API Keys (Free)

### Google Gemini (Primary)

1. Go to [Google AI Studio](https://aistudio.google.com/apikey)
2. Click "Create API Key"
3. Add to `.env`: `GEMINI_API_KEY=your_key_here`

### Groq (Recommended Fallback)

1. Go to [Groq Console](https://console.groq.com/keys)
2. Create a new API key
3. Add to `.env`: `GROQ_API_KEY=your_key_here`

:::tip
The **Google AI API key** is the recommended starting point. It enables two Gemini legs (3.5 Flash Lite, then 3.1 Flash Lite), which draw on separate per-model quotas. Adding a **Groq API key** is strongly recommended as a cross-vendor fallback (GPT-OSS 120B) so a Google-wide outage still scores.
:::

## Run Locally

```bash
# development server with hot reload
pnpm dev

# the app will be available at http://localhost:5173
```

## Build for Production

```bash
# create production build
pnpm build

# preview the production build locally
pnpm preview
```

## Verify It Works

1. Open `http://localhost:5173`
2. Navigate to `/scanner`
3. Upload a PDF or DOCX resume
4. You should see scores from all 6 platforms

If you see a `503` error, check that your API keys are correctly set in `.env`.
