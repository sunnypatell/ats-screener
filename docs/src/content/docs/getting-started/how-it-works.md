---
title: How It Works
description: Architecture overview of resume parsing, scoring, and AI analysis.
---

ATS Screener combines client-side document parsing with AI-powered analysis to simulate how each platform would evaluate your resume.

## Architecture

```
Browser                          Server (Node Functions)
┌─────────────────────┐          ┌──────────────────────┐
│ 1. Upload PDF/DOCX  │          │                      │
│ 2. Parse in browser │───text──▶│ 3. Gemini AI scores  │
│ 4. Display results  │◀──JSON───│    from 6 platforms  │
└─────────────────────┘          └──────────────────────┘
```

### Step 1: Client-Side Parsing

When you upload a resume:

- **PDF files** are parsed using Mozilla's `pdfjs-dist` running in a Web Worker. This extracts all text content, preserving structure.
- **DOCX files** are parsed using `mammoth`, which converts Word documents to clean text.

All parsing happens in your browser. The file itself is never uploaded anywhere.

### Step 2: Text Extraction

The parser extracts structured data:

- **Contact info** (name, email, phone, LinkedIn, GitHub)
- **Sections** (experience, education, skills, projects, certifications, summary)
- **Dates** and timeline information
- **Raw text** for keyword analysis

### Step 3: AI Analysis

The extracted text (not the file) is sent to a SvelteKit server endpoint, which proxies it to Gemini AI. The AI evaluates the resume from 6 different platform perspectives, each with unique:

- Parsing strictness levels
- Keyword matching strategies (exact, fuzzy, semantic)
- Section weight distributions
- Scoring quirks and edge cases

### Step 4: Results

The AI returns structured JSON with per-platform scores, breakdowns, keyword analysis, and suggestions. The frontend renders this as an interactive dashboard.

## Privacy

What happens to your data at each step:

1. **Files stay local.** PDF/DOCX parsing happens entirely in your browser. The original file is never uploaded.
2. **Only text is transmitted, minus the contact details we can recognise.** The extracted text (not the original file) is sent for AI analysis. Emails, phone numbers, links that start with `http` or `www`, and the name at the top of your resume are replaced by placeholders first. Street addresses, phone numbers from outside North America without a leading `+`, the names of your references, bare domains such as `janedoe.dev` and unusual layouts can still get through. Scoring runs on free tiers (Google Gemini, then Groq), and Google's free tier may use what it receives to improve its products. See the [privacy notice](/docs/legal/privacy/) for the full picture.
3. **Scan history is stored in Firebase.** Your scores, the AI feedback (which can quote short passages of your resume) and scan metadata are saved to your account in Firestore so you can track progress over time. Other users can't see it. The author keeps a short log entry per scan (account, file name, scores), see the [privacy notice](/docs/legal/privacy/).
4. **Free account required.** Sign in with Google or email/password to use the scanner. This enables scan history and prevents abuse.
5. **Open source.** You can verify all of the above by reading the [source code](https://github.com/sunnypatell/ats-screener).

:::note[Zero Cost to You]
The live instance is hosted by [Sunny Patel](https://sunnypatel.net) using free-tier API keys. All infrastructure (Vercel, Firebase Spark, Gemini, Groq) runs on free tiers.
:::

:::note
The `_provider` field in API responses tells you which provider handled your request.
:::
