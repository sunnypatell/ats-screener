<p align="center">
  <a href="https://ats-screener.vercel.app">
    <img src=".github/hero.png" alt="ATS Screener" width="800" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="MIT License" />
  <img src="https://img.shields.io/badge/SvelteKit_2-Svelte_5-FF3E00?style=for-the-badge&logo=svelte&logoColor=white" alt="SvelteKit 2, Svelte 5" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Firebase-Auth-FFCA28?style=for-the-badge&logo=firebase&logoColor=black" alt="Firebase" />
  <img src="https://img.shields.io/badge/Cost-$0-22c55e?style=for-the-badge" alt="Free" />
</p>

<h1 align="center">ATS Screener</h1>

<p align="center">
  <strong>Free, open-source resume screener that simulates how 6 real enterprise ATS platforms parse, filter, and score your resume.</strong>
</p>

<p align="center">
  Workday &bull; Taleo (Oracle) &bull; iCIMS &bull; Greenhouse &bull; Lever &bull; SuccessFactors (SAP)
</p>

<p align="center">
  <a href="https://ats-screener.vercel.app">Live App</a> &bull;
  <a href="https://ats-screener.vercel.app/docs">Documentation</a> &bull;
  <a href="https://github.com/sunnypatell/ats-screener/issues">Issues</a> &bull;
  <a href="https://github.com/sunnypatell/ats-screener/blob/main/CONTRIBUTING.md">Contribute</a>
</p>

---

## Why I Built This

I got tired of uploading my resume to "free ATS checkers" that would analyze it, show me a score preview, then lock the actual results behind a $30/month paywall. Every single one of them. They all give you one generic score based on made-up algorithms that have nothing to do with how real applicant tracking systems work.

The thing is, real ATS platforms don't all evaluate resumes the same way. Taleo does strict literal keyword matching. Greenhouse doesn't auto-score at all. iCIMS uses ML-based semantic matching. A single "ATS score" is meaningless if it doesn't tell you which system you're up against.

So I built ATS Screener to give students and job seekers what those paid tools won't: **6 honest scores from 6 real platforms**, completely free, completely open source. No paywall, no upsell, no "premium tier" hiding your results. Create a free account and start scanning. Your resume file is parsed entirely in your browser and never uploaded to any server.

> Built by [Sunny Patel](https://sunnypatel.net), a student who got tired of paying for meaningless ATS scores.

> [!CAUTION]
> This is an independent research project and is **not intended to defame, misrepresent, or make claims about any ATS platform or vendor**. All scoring simulations are approximations based on publicly available documentation, community reports, and general industry knowledge. They do not reflect the actual proprietary algorithms of any platform. ATS Screener is not affiliated with or endorsed by Workday, Oracle (Taleo), iCIMS, Greenhouse, Lever, SAP (SuccessFactors), or any other ATS vendor. The goal is to help students and job seekers get a general sense of how their resume might perform across different types of resume screening approaches used by leading HCM providers.

## How It Works

```
Resume (PDF/DOCX)  -->  Client-Side Parser  -->  Extracted Text  -->  Gemini Flash Lite  -->  6 Platform Scores
                        (in browser)              (sections,          (server)        (formatting, keywords,
                        file never uploaded       skills, dates)                       experience, education)

Job Description (optional)  -->  Targeted Keyword Matching Against Each Platform's Strategy
```

1. **Upload your resume** (PDF or DOCX). Parsed entirely client-side (PDFs in a Web Worker). The file itself is never uploaded.
2. **Optionally paste a job description** for targeted scoring with keyword matching.
3. **Get scored by 6 systems**, each with different weights for formatting, keywords, sections, experience, education, and quantified results.
4. **See what to fix** with platform-specific suggestions ranked by impact, telling you exactly what to change and why.

## Platform Profiles

Each profile is based on research into the platform's documented parsing and matching behavior:

| Platform           | Vendor     | Keyword Strategy       | Key Behavior                                                     |
| ------------------ | ---------- | ---------------------- | ---------------------------------------------------------------- |
| **Workday**        | Workday    | Exact + HiredScore AI  | Strict parser, skips headers/footers, penalizes creative formats |
| **Taleo**          | Oracle     | Literal exact match    | Strictest keyword matching, auto-reject via Req Rank             |
| **iCIMS**          | iCIMS      | Semantic (ML-based)    | Role Fit AI, grammar-based NLP parser, most forgiving            |
| **Greenhouse**     | Greenhouse | Semantic (LLM-based)   | No auto-scoring by design, human review with scorecards          |
| **Lever**          | Employ     | Stemming-based         | No ranking, search-dependent, abbreviation-blind                 |
| **SuccessFactors** | SAP        | Taxonomy normalization | Textkernel parser, Joule AI skills matching                      |

## Tech Stack

| Layer            | Choice                                                                        | Why                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Framework**    | SvelteKit 2, Svelte 5 (runes)                                                 | Compiled to vanilla JS, ~15KB runtime. No VDOM overhead.                                                                 |
| **Styling**      | Scoped CSS + CSS custom properties                                            | Dark glassmorphic design. No Tailwind. Component-scoped.                                                                 |
| **PDF Parsing**  | pdfjs-dist (Web Worker)                                                       | Mozilla-maintained, fully client-side.                                                                                   |
| **DOCX Parsing** | mammoth                                                                       | Client-side Word to text extraction.                                                                                     |
| **NLP**          | Custom TF-IDF + tokenizer + skills taxonomy                                   | Lightweight, browser-native, supports 8+ industries.                                                                     |
| **LLM**          | Gemini 3.5 Flash Lite, then GPT-OSS 120B via Groq, then Gemini 3.1 Flash Lite | Free tiers only. Gemini quotas are per model, and Groq adds a second vendor, so no single limit or outage stops scoring. |
| **Auth**         | Firebase Authentication                                                       | Google + email/password sign-in. Free Spark plan.                                                                        |
| **Storage**      | Cloud Firestore                                                               | Scan history per user. Free Spark plan.                                                                                  |
| **Hosting**      | Vercel                                                                        | Free hobby tier. Node functions on Fluid Compute for the API.                                                            |
| **Testing**      | Vitest                                                                        | Unit and integration coverage of the engine, API and stores.                                                             |

**Total infrastructure cost: $0.** Everything runs on free tiers.

## Quick Start

```bash
git clone https://github.com/sunnypatell/ats-screener.git
cd ats-screener
pnpm install
```

Copy `.env.example` to `.env` and add your API keys:

```bash
cp .env.example .env
# add GEMINI_API_KEY and PUBLIC_FIREBASE_* values
```

```bash
pnpm dev        # start dev server
pnpm test       # run tests
pnpm check      # typecheck
pnpm lint       # lint
pnpm build      # production build
```

## Self-Hosting

Auth and storage adapt to whatever you configure in `.env`, so you can run it three ways without touching code:

| Mode                    | Enable with                         | Sign-in                          | Scan history         |
| ----------------------- | ----------------------------------- | -------------------------------- | -------------------- |
| **Hosted (Firebase)**   | `PUBLIC_FIREBASE_PROJECT_ID` + keys | Google / email                   | Firestore (synced)   |
| **Anonymous self-host** | leave Firebase + LDAP unset         | none (open scanner)              | browser localStorage |
| **Active Directory**    | `LDAP_URL` + service account        | AD username + password (on-prem) | per user, local      |

LLM providers are independent of all this: set `GEMINI_API_KEY`/`GROQ_API_KEY` for the cloud chain, or `OLLAMA_BASE_URL` to run fully local. Mode precedence is LDAP > Firebase > anonymous. See the [self-hosting docs](https://ats-screener.vercel.app/docs/self-hosting/configuration) and the [Active Directory guide](https://ats-screener.vercel.app/docs/self-hosting/active-directory).

## Project Structure

```
src/
├── routes/
│   ├── +page.svelte              # Landing page
│   ├── scanner/+page.svelte      # Scanner (upload, parse, score, results)
│   ├── login/+page.svelte        # Auth (Google + email/password)
│   ├── history/+page.svelte      # Scan history (past results)
│   └── api/analyze/+server.ts    # LLM proxy endpoint
├── lib/
│   ├── components/
│   │   ├── landing/              # Hero, Features, HowItWorks, Footer
│   │   ├── scoring/              # ScoreDashboard, ScoreCard, ScoreBreakdown
│   │   ├── upload/               # ResumeUploader, JobDescriptionInput
│   │   └── ui/                   # Navbar, UserMenu, AuthButton, Logo, animations
│   ├── engine/
│   │   ├── parser/               # PDF/DOCX parsing, section detection
│   │   ├── scorer/               # 6 ATS profiles + scoring engine
│   │   ├── nlp/                  # Tokenizer, TF-IDF, skills taxonomy
│   │   └── llm/                  # Gemini client, prompts
│   ├── stores/                   # Svelte 5 rune stores (auth, resume, scores)
│   └── styles/                   # CSS tokens, global styles
├── docs/                         # Astro Starlight documentation site
└── tests/                        # Vitest unit + integration tests
```

## Scoring Engine

Each ATS profile applies different weights to 6 scoring dimensions:

- **Formatting** - parseability, structure, ATS-friendliness
- **Keyword Match** - exact/fuzzy/semantic matching (varies by platform)
- **Sections** - presence of required sections (contact, experience, education, skills)
- **Experience** - quantified achievements, action verbs, bullet count
- **Education** - degree, field relevance, institution
- **Quantification** - share of bullets with measurable results

Two modes: **General** (resume only) for ATS readiness, or **Targeted** (resume + job description) for role-specific keyword matching.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and contribution guidelines.

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting. Resume files are parsed client-side and never uploaded. Extracted text is sent to free-tier LLMs (Gemini, then Groq, then a second Gemini model) for analysis. Emails, phone numbers, links that start with `http` or `www`, and the name recognised at the top of the resume are replaced by placeholders on the server first. Street addresses, phone numbers from outside North America without a leading `+`, the names of references, bare domains such as `janedoe.dev` and unusual layouts can still get through. The [privacy notice](https://ats-screener.vercel.app/docs/legal/privacy/) has the full picture.

## License

[MIT](LICENSE) - [Sunny Patel](https://sunnypatel.net)
