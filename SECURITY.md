# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in ATS Screener, please report it responsibly. The canonical disclosure channel is also published as a [`/.well-known/security.txt`](https://ats-screener.vercel.app/.well-known/security.txt) per [RFC 9116](https://www.rfc-editor.org/rfc/rfc9116).

**Do not open a public issue.**

Instead, email **sunnypatel124555@gmail.com** (or open a private advisory on GitHub) with:

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if you have one)

I'll acknowledge receipt within 48 hours and work on a fix promptly.

## Scope

This project has both client-side and server-side components. Security considerations include:

- **Resume file privacy**: Resume files (PDF/DOCX) are parsed entirely in the browser (PDFs in a Web Worker). The original file is never uploaded to any server.
- **Text transmission**: Extracted text from your resume is sent to a free-tier AI provider for scoring: Google Gemini first, then Groq, then a second Gemini model. Before it leaves the server, emails, phone numbers, links and the name recognised at the top of the resume are replaced with placeholders (the [privacy notice](https://ats-screener.vercel.app/docs/legal/privacy/) lists what can still get through). Only the text content is transmitted, not the file itself.
- **Authentication**: Firebase Authentication handles user sign-in (Google + email/password). Auth tokens are managed by the Firebase SDK. Email is normalized (trim + lowercase) at signup/signin to prevent duplicate-account creation from casing variants.
- **Data storage**: Scan history (scores, keyword lists, metadata and the AI feedback, which can quote short passages of the resume) is stored in Cloud Firestore. Each user can only read/write their own data via Firestore security rules, which also cap how much one account can store and save per day.
- **API key protection**: Server-side API keys (Gemini, etc.) are stored as environment variables and never exposed to the client.
- **Public user counter**: Only a verified Gmail address can raise it, once per mailbox, by exactly one. The rules compare the total before and after the whole request.
- **Rate limiting**: The LLM proxy endpoint implements per-IP rate limiting (10 RPM, 200 RPD) and emits a standard `Retry-After` header on `429`. The address comes from the server adapter, never from a header the client can set. On the hosted app a Vercel firewall rule also caps each address across server instances. The cleanup sweep is throttled so an over-threshold map cannot stall request handling.
- **Input sanitization**: All user inputs (resume text, job descriptions, OG / share query params) are validated and length-capped before processing. Tampered share parameters are clamped (e.g. `pass <= total`) so a crafted URL cannot render impossible state.
- **Security headers**: App responses and the docs pages set HSTS (2y, includeSubDomains, preload), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` opting out of `camera`, `microphone`, `geolocation`, `payment`, `usb`, `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.
- **Content Security Policy**: Currently shipped in `Content-Security-Policy-Report-Only` mode with violations posted to `/api/csp-report` (logged to Vercel logs only, no persistent storage). The directives cover SvelteKit hydration and, when Firebase sign-in is active, Firebase Auth + Firestore.
- **Static-file path traversal**: The `/docs/[...slug]` catchall validates that every resolved file path stays under `static/docs/` (resolve + `startsWith` check, plus `realpath` check against symlink escapes).

## Supported Versions

| Version | Supported |
| ------- | --------- |
| Latest  | Yes       |
| Older   | No        |

## Disclosure Policy

- Vulnerabilities will be patched in the latest version
- A security advisory will be published on GitHub after the fix is released
- Credit will be given to the reporter (unless they prefer anonymity)
