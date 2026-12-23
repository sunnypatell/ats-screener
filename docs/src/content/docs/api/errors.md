---
title: Error Handling
description: API error codes, meanings, and how to handle them.
---

Errors from `/api/analyze` return JSON with a descriptive message, apart from the `403`.

## Error Codes

| Status | Code                | Meaning                                                                                                |
| ------ | ------------------- | ------------------------------------------------------------------------------------------------------ |
| `400`  | Bad Request         | Invalid JSON body, wrong Content-Type, missing required fields, input too long, or mode not recognized |
| `401`  | Unauthorized        | Active Directory mode only: the request has no valid session                                           |
| `403`  | Forbidden           | Form or plain-text Content-Type sent from outside the site. The body is plain text                     |
| `429`  | Too Many Requests   | Rate limit exceeded                                                                                    |
| `503`  | Service Unavailable | All LLM providers failed, or no provider is configured                                                 |

## Error Response Format

A `400` carries its text in `message`:

```json
{
	"message": "Human-readable error description"
}
```

A `401`, `429` or `503` carries it in `error`:

```json
{
	"error": "Human-readable error description"
}
```

A `503` also has `"fallback": true`, which tells the client to score locally with the rule-based engine instead. A `429` also has `retryAfter`, in seconds.

:::note
Send `Accept: application/json`. A `400` is returned as an HTML page when the request has no `Accept` header or prefers `text/html`.
:::

## Common Errors

### 400 or 403: Missing or Invalid Content-Type

The request must include `Content-Type: application/json`. If you leave it out, `curl -d` and `fetch` label the body as a form or as plain text, and a production build refuses that with `403` and the text `Cross-site POST form submissions are forbidden`. Any other type gets a `400`.

### 400: Missing resumeText

```json
{
	"message": "resumeText is required"
}
```

**Fix:** Include the `resumeText` field in your request body.

### 400: Input Too Long

```json
{
	"message": "resumeText exceeds maximum length of 50,000 characters"
}
```

Resume text is capped at 50,000 characters and job descriptions at 20,000. If you're hitting this limit, trim whitespace or reduce content.

### 401: Not Signed In

```json
{
	"error": "authentication required"
}
```

Only on self-hosted instances with [Active Directory](/docs/self-hosting/active-directory/) sign-in. The API needs the same session cookie as the scanner page.

### 429: Rate Limited

```json
{
	"error": "rate limit exceeded: too many requests this minute. retry after 60s.",
	"retryAfter": 60
}
```

**Fix:** Wait for the number of seconds in `Retry-After`, then retry. See [Rate Limits](/docs/api/rate-limits/).

### 503: All Providers Down

```json
{
	"error": "all LLM providers failed",
	"fallback": true
}
```

Every configured provider failed, hit its quota or returned something that isn't valid JSON. The route tries the next provider on each of these before it gives up.

**Fix:** Retry later (Gemini's daily quotas reset at midnight Pacific time; Groq limits are mostly per minute) or self-host with your own API keys.

If no provider is set up at all, the text is `no LLM providers configured`. See [Configuration](/docs/self-hosting/configuration/).
