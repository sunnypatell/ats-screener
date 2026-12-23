import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyScore } from '$engine/scorer/classification';

// WCAG 2.1 contrast guard for design tokens and score tier colors.
//
// methodology:
//   - relative luminance per WCAG 2.1 formula (sRGB gamma correction).
//   - contrast ratio = (L_lighter + 0.05) / (L_darker + 0.05).
//   - semi-transparent text tokens are alpha-composited over the page
//     background before luminance is computed.
//   - thresholds: >= 4.5:1 for normal text, >= 3:1 for large text
//     (>= 18pt / >= 14pt bold, i.e. >= 24px / >= 18.67px bold).
//
// what this catches:
//   - token regressions if someone loosens --text-tertiary back below 4.5:1.
//   - a score tier color (classification.ts) that falls below AA on the dark bg.

// ---- wcag math ----

function linearize(c255: number): number {
	const s = c255 / 255;
	return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(r: number, g: number, b: number): number {
	return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(l1: number, l2: number): number {
	const lighter = Math.max(l1, l2);
	const darker = Math.min(l1, l2);
	return (lighter + 0.05) / (darker + 0.05);
}

// composite rgba(r,g,b,alpha) over a solid background and return integer RGB
function compositeOver(
	r: number,
	g: number,
	b: number,
	alpha: number,
	bgR: number,
	bgG: number,
	bgB: number
): [number, number, number] {
	return [
		Math.round(r * alpha + bgR * (1 - alpha)),
		Math.round(g * alpha + bgG * (1 - alpha)),
		Math.round(b * alpha + bgB * (1 - alpha))
	];
}

// ---- token extraction ----

// parses --name: <value>; lines from a :root block in a css file.
// returns a map of property name to raw value string.
function parseRootTokens(css: string): Map<string, string> {
	const rootMatch = css.match(/:root\s*\{([^}]+)\}/s);
	if (!rootMatch) return new Map();
	const body = rootMatch[1];
	const map = new Map<string, string>();
	for (const line of body.split('\n')) {
		const m = line.match(/^\s*(--[a-zA-Z0-9-]+)\s*:\s*(.+?);?\s*$/);
		if (m) map.set(m[1], m[2].trim().replace(/;$/, ''));
	}
	return map;
}

// parses #rrggbb or #rgb to [r,g,b].
function parseHex(hex: string): [number, number, number] | null {
	const h = hex.replace('#', '');
	if (h.length === 3) {
		return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
	}
	if (h.length === 6) {
		return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
	}
	return null;
}

// parses rgba(r, g, b, a) to { r, g, b, a }. returns null on failure.
function parseRgba(v: string): { r: number; g: number; b: number; a: number } | null {
	const m = v.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
	if (!m) return null;
	return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
}

// ---- test setup ----

const tokensPath = join(process.cwd(), 'src/lib/styles/tokens.css');
const tokensCSS = readFileSync(tokensPath, 'utf-8');
const tokens = parseRootTokens(tokensCSS);

// page background is --color-bg-primary: #0a0a1a
const pageBgHex = tokens.get('--color-bg-primary') ?? '#0a0a1a';
const pageBgRgb = parseHex(pageBgHex) ?? [10, 10, 26];
const [bgR, bgG, bgB] = pageBgRgb;
const bgL = luminance(bgR, bgG, bgB);

// resolve a token value to a final [r,g,b] after compositing over page bg.
// supports: #rrggbb, rgba(r,g,b,a), and bare var(--token) single-level references.
function resolveToken(name: string): [number, number, number] | null {
	const raw = tokens.get(name);
	if (!raw) return null;

	// bare hex
	if (raw.startsWith('#')) return parseHex(raw);

	// rgba / rgb
	const rgba = parseRgba(raw);
	if (rgba) {
		if (rgba.a >= 0.999) return [rgba.r, rgba.g, rgba.b];
		return compositeOver(rgba.r, rgba.g, rgba.b, rgba.a, bgR, bgG, bgB);
	}

	// single-level var() reference
	const varMatch = raw.match(/^var\((--[a-zA-Z0-9-]+)\)$/);
	if (varMatch) return resolveToken(varMatch[1]);

	return null;
}

function ratio(name: string): number {
	const rgb = resolveToken(name);
	if (!rgb) throw new Error(`cannot resolve token ${name}`);
	const textL = luminance(...rgb);
	return contrastRatio(bgL, textL);
}

function ratioHex(hex: string): number {
	const rgb = parseHex(hex);
	if (!rgb) throw new Error(`cannot parse hex ${hex}`);
	const textL = luminance(...rgb);
	return contrastRatio(bgL, textL);
}

// contrast of text over a tinted glass button background.
// many UI components use a button bg of rgba(accent, alpha) over the page bg,
// then place the accent color as text. we composite the button bg first, then
// check text against that composited surface.
function ratioTextOnTintedBg(
	textHex: string,
	bgAccentR: number,
	bgAccentG: number,
	bgAccentB: number,
	bgAccentA: number
): number {
	const [btnBgR, btnBgG, btnBgB] = compositeOver(
		bgAccentR,
		bgAccentG,
		bgAccentB,
		bgAccentA,
		bgR,
		bgG,
		bgB
	);
	const btnBgL = luminance(btnBgR, btnBgG, btnBgB);
	const textRgb = parseHex(textHex);
	if (!textRgb) throw new Error(`cannot parse hex ${textHex}`);
	const textL = luminance(...textRgb);
	return contrastRatio(btnBgL, textL);
}

// ---- tests ----

const BODY_TEXT_MIN = 4.5; // wcag AA normal text
const UI_TEXT_MIN = 3.0; // wcag AA large text / UI components >= 18pt or 14pt bold

describe('wcag 2.1 AA contrast: design token pairs on --color-bg-primary (#0a0a1a)', () => {
	it('--text-primary on bg meets 4.5:1 (body text floor)', () => {
		expect(ratio('--text-primary')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--text-secondary on bg meets 4.5:1 (body text floor)', () => {
		expect(ratio('--text-secondary')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--text-tertiary on bg meets 4.5:1 (body text floor, lifted from 0.4 to 0.5 alpha)', () => {
		// this is the token most at risk. it was at rgba(255,255,255,0.4) = 3.78:1 before
		// this audit, which failed AA. now at rgba(255,255,255,0.5) = 5.36:1.
		expect(ratio('--text-tertiary')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--accent-cyan on bg meets 4.5:1 (used as link/focus color)', () => {
		expect(ratio('--text-accent')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--accent-blue on bg meets 4.5:1 (used in button text)', () => {
		expect(ratio('--accent-blue')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--accent-green on bg meets 4.5:1 (used in pass/success labels)', () => {
		expect(ratio('--accent-green')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--accent-amber on bg meets 4.5:1 (used in warning labels)', () => {
		expect(ratio('--accent-amber')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--accent-red on bg meets 4.5:1 (used in error/fail labels)', () => {
		expect(ratio('--accent-red')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	it('--accent-purple on bg meets 4.5:1 (used in badge/decorative text)', () => {
		expect(ratio('--accent-purple')).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});
});

describe('wcag 2.1 AA contrast: score tier colors', () => {
	it.each([85, 70, 50, 20])('the color a score of %i is written in meets 4.5:1', (score) => {
		expect(ratioHex(classifyScore(score).color)).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});
});

describe('wcag 2.1 AA contrast: UI component text on tinted glass backgrounds', () => {
	// ShareBadge linkedin button: bg = rgba(10,102,194,0.15) over page bg.
	// text was #0a66c2 = 3.10:1 on that tinted surface (fail). fixed to
	// var(--accent-blue) = #3b82f6 = 4.79:1.
	it('--accent-blue (#3b82f6) on linkedin-tinted btn bg meets 4.5:1', () => {
		const r = ratioTextOnTintedBg(tokens.get('--accent-blue')!, 10, 102, 194, 0.15);
		expect(r).toBeGreaterThanOrEqual(BODY_TEXT_MIN);
	});

	// primary button: bg = rgba(6,182,212,0.12), text = #06b6d4.
	it('#06b6d4 (cyan) on cyan-tinted btn bg meets 3:1 (large text button)', () => {
		const r = ratioTextOnTintedBg(tokens.get('--accent-cyan')!, 6, 182, 212, 0.12);
		expect(r).toBeGreaterThanOrEqual(UI_TEXT_MIN);
	});
});

describe('wcag 2.1 AA contrast: token extraction sanity', () => {
	it('parsed --color-bg-primary as #0a0a1a', () => {
		expect(tokens.get('--color-bg-primary')).toBe('#0a0a1a');
	});

	it('parsed --text-primary as rgba with alpha >= 0.9', () => {
		const raw = tokens.get('--text-primary') ?? '';
		const rgba = parseRgba(raw);
		expect(rgba).not.toBeNull();
		expect(rgba!.a).toBeGreaterThanOrEqual(0.9);
	});

	it('parsed --text-tertiary as rgba with alpha >= 0.49 (floor set by this audit)', () => {
		// alpha 0.49 composites to 5.14:1 which still passes 4.5:1.
		// if someone drops it below 0.49 this test catches the regression.
		const raw = tokens.get('--text-tertiary') ?? '';
		const rgba = parseRgba(raw);
		expect(rgba).not.toBeNull();
		expect(rgba!.a).toBeGreaterThanOrEqual(0.49);
	});
});
