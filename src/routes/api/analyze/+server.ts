import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { buildFullScoringPrompt, buildJDAnalysisPrompt } from '$engine/llm/prompts';
import { logger } from '$lib/log';
import { hashPrompt, getCached, setCached } from './cache';
import { checkRateLimit } from './rate-limiter';
import { buildProviders, PROVIDER_ENV_KEYS } from './providers';
import { redactContactDetails } from './redact';
import { resolveAuthMode } from '$lib/server/auth/config';
import { clientKey } from '$lib/server/client-key';

// tries each provider in sequence until one succeeds and returns JSON the client can use
async function callLLM(
	prompt: string,
	env: Record<string, string>,
	usable: (parsed: Record<string, unknown>) => boolean
): Promise<{ parsed: Record<string, unknown>; provider: string } | null> {
	const providers = buildProviders(env);
	for (const provider of providers) {
		const secret = env[provider.configKey] ?? '';
		if (!secret) continue;

		try {
			const { url, init } = provider.buildRequest(prompt, secret);

			// one signal for headers and body, so a stalled body read can't outlive the budget
			const response = await fetch(url, {
				...init,
				signal: AbortSignal.timeout(provider.timeoutMs)
			});

			if (!response.ok) {
				const errBody = await response.text().catch(() => '');
				logger.warn('llm.provider_http_error', {
					provider: provider.name,
					status: response.status,
					errorPreview: errBody.slice(0, 300)
				});
				continue;
			}

			const data = await response.json();
			const text = provider.extractText(data);

			if (!text) {
				logger.warn('llm.provider_empty_text', { provider: provider.name });
				continue;
			}

			// validate JSON before accepting this provider's response
			const parsed = extractJSON(text) as Record<string, unknown> | null;
			if (!parsed || typeof parsed !== 'object') {
				logger.warn('llm.provider_unparseable_json', { provider: provider.name });
				continue;
			}
			// the client drops these and scores rule-based, so the next leg gets its chance instead
			if (!usable(parsed)) {
				logger.warn('llm.provider_bad_shape', { provider: provider.name });
				continue;
			}

			return { parsed, provider: provider.name };
		} catch (err) {
			const isTimeout = err instanceof DOMException && err.name === 'TimeoutError';
			logger.warn(isTimeout ? 'llm.provider_timeout' : 'llm.provider_failed', {
				provider: provider.name,
				...(isTimeout
					? { timeoutMs: provider.timeoutMs }
					: { error: err instanceof Error ? err.message : String(err) })
			});
			continue;
		}
	}

	return null;
}

// tries to extract JSON from potentially messy LLM output
function extractJSON(raw: string): unknown {
	// try direct parse first
	const trimmed = raw.trim();
	try {
		return JSON.parse(trimmed);
	} catch {
		// ignore, try cleaning
	}

	// strip markdown fences
	const cleaned = trimmed.replace(/```json\n?|\n?```/g, '').trim();
	try {
		return JSON.parse(cleaned);
	} catch {
		// ignore, try finding JSON object
	}

	// try to find the first { ... } block
	const start = cleaned.indexOf('{');
	const end = cleaned.lastIndexOf('}');
	if (start !== -1 && end > start) {
		try {
			return JSON.parse(cleaned.slice(start, end + 1));
		} catch {
			// give up
		}
	}

	return null;
}

// must exceed the sum of every provider timeout in the chain (25 + 12 + 20 = 57s) or
// the last leg gets killed by the platform before it can answer, which silently turns
// a 3-provider chain into a shorter one
export const config = {
	maxDuration: 60
};

interface RequestBody {
	mode: 'full-score' | 'analyze-jd';
	resumeText?: string;
	jobDescription?: string;
}

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	// in ldap self-host mode the scanner sits behind a login, so the analyze API
	// requires a valid session too (defense in depth). public and unchanged in
	// the hosted firebase deploy and anonymous self-host (resolveAuthMode is
	// 'ldap' only when LDAP_URL is set, which neither of those configures).
	if (resolveAuthMode(env) === 'ldap' && !locals.user) {
		return json({ error: 'authentication required' }, { status: 401 });
	}

	// driven off PROVIDER_ENV_KEYS so adding a provider cannot leave its key behind here
	const keys: Record<string, string> = Object.fromEntries(
		PROVIDER_ENV_KEYS.map((k) => [k, env[k] ?? ''])
	);

	if (buildProviders(keys).length === 0) {
		return json({ error: 'no LLM providers configured', fallback: true }, { status: 503 });
	}

	// only the adapter knows which address to trust, a client can send any x-forwarded-for it likes
	let ip: string | undefined;
	try {
		ip = getClientAddress();
	} catch {
		// adapter-node throws when ADDRESS_HEADER is set and the request skipped the proxy
	}
	const limit = checkRateLimit(clientKey(ip));
	if (!limit.allowed) {
		const reasonMsg =
			limit.reason === 'minute' ? 'too many requests this minute' : 'daily limit reached';
		return json(
			{
				error: `rate limit exceeded: ${reasonMsg}. retry after ${limit.retryAfterSec}s.`,
				retryAfter: limit.retryAfterSec
			},
			{
				status: 429,
				headers: { 'Retry-After': String(limit.retryAfterSec) }
			}
		);
	}

	// validate Content-Type
	const contentType = request.headers.get('content-type') ?? '';
	if (!contentType.includes('application/json')) {
		throw error(400, 'Content-Type must be application/json');
	}

	let body: RequestBody;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	// the length checks below assume strings, so a number or object here would 500 on .trim()
	if (
		!body ||
		typeof body !== 'object' ||
		(body.resumeText !== undefined && typeof body.resumeText !== 'string') ||
		(body.jobDescription !== undefined && typeof body.jobDescription !== 'string')
	) {
		throw error(400, 'resumeText and jobDescription must be strings');
	}

	// validate resume text isn't empty/whitespace and enforce length cap
	if (body.resumeText !== undefined) {
		if (body.resumeText.trim().length === 0) {
			throw error(400, 'resumeText cannot be empty');
		}
		if (body.resumeText.length > 50_000) {
			throw error(400, 'resumeText exceeds maximum length of 50,000 characters');
		}
	}

	// enforce length cap on job description
	if (body.jobDescription !== undefined && body.jobDescription.length > 20_000) {
		throw error(400, 'jobDescription exceeds maximum length of 20,000 characters');
	}

	// validate mode is a known value (prevent prompt injection via mode)
	if (body.mode && !['full-score', 'analyze-jd'].includes(body.mode)) {
		throw error(400, 'invalid mode');
	}

	// build the prompt based on mode
	let prompt: string;
	let usable: Parameters<typeof callLLM>[2];

	switch (body.mode) {
		case 'full-score':
			if (!body.resumeText) throw error(400, 'resumeText is required');
			prompt = buildFullScoringPrompt(redactContactDetails(body.resumeText), body.jobDescription);
			usable = (parsed) => Array.isArray(parsed.results) && parsed.results.length > 0;
			break;
		case 'analyze-jd':
			if (!body.jobDescription) throw error(400, 'jobDescription is required');
			prompt = buildJDAnalysisPrompt(body.jobDescription);
			usable = (parsed) => !Array.isArray(parsed);
			break;
		default:
			throw error(400, 'invalid mode');
	}

	const securityHeaders = {
		'X-Content-Type-Options': 'nosniff',
		'X-Frame-Options': 'DENY',
		'Cache-Control': 'no-store'
	};

	// content-addressed cache: identical prompts return identical results, no LLM call
	const cacheKey = await hashPrompt(prompt);
	const cached = getCached(cacheKey);
	if (cached) {
		return json(
			{ ...cached.parsed, _provider: cached.provider, _fallback: false, _cached: true },
			{ headers: securityHeaders }
		);
	}

	const result = await callLLM(prompt, keys, usable);

	if (!result) {
		// every leg failing is an outage, not a retryable blip - the per-provider
		// warnings above are individually unremarkable, so this is the only line
		// that distinguishes "one provider hiccuped" from "nobody is scoring"
		logger.error('llm.all_providers_failed', {
			providers: buildProviders(keys).map((p) => p.name),
			mode: body.mode
		});
		return json({ error: 'all LLM providers failed', fallback: true }, { status: 503 });
	}

	setCached(cacheKey, result.parsed, result.provider);

	return json(
		{ ...result.parsed, _provider: result.provider, _fallback: false, _cached: false },
		{ headers: securityHeaders }
	);
};
