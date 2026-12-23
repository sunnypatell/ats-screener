import { extractName } from '$engine/parser/contact-extractor';
import { headlineName } from './headline-name';

// gemini's unpaid tier may use inputs to improve google's products and lets human reviewers
// read them, so direct identifiers never leave the server. typed placeholders keep
// "contact info present" scoreable.

// takes each run whole even without an '@', since retrying from every character is quadratic
// latin only: chinese or korean text may touch an address without a space
const EMAIL =
	/([\p{Script=Latin}\p{M}\d._%+-]+)(@[\p{Script=Latin}\p{M}\d.-]+\.\p{Script=Latin}{2,})?/gu;
// linkedin percent-encodes an accent in the address it copies
const PROFILE_URL =
	/(?:https?:\/\/)?(?:www\.)?(linkedin|github)\.com\/(?:(?:mwlite\/)?in\/|pub\/)?([\w%\p{Script=Latin}\p{M}-]+)\/?/giu;
const URL = /(?:https?:\/\/|\bwww\.)[^\s)>\]]+/gi;
// a leading + is a strong enough signal to take any 8-15 digit run; the lookbehind spares "C++17"
const INTL_PHONE = /(?<![\w+])\+\d[\d\s().-]{6,18}\d/g;
// ten digits with optional separators, so date ranges, years and metrics are left alone
const PHONE = /(?:\b1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
// headings and titles the name heuristic would otherwise take for a two-word name
const NOT_A_NAME =
	/\b(resume|curriculum|vitae|cv|engineer|developer|manager|analyst|designer|consultant|specialist|scientist|intern|summary|profile|objective|experience|education|skills|contact)\b/i;

export function redactContactDetails(text: string): string {
	let handles = '';
	const collect = (handle: string, tag: string) => {
		handles += ` ${handle.toLowerCase()}`;
		return tag;
	};
	let out = text
		.replace(EMAIL, (run, local: string, domain?: string) =>
			domain ? collect(local, '[email]') : run
		)
		.replace(PROFILE_URL, (_, site: string, handle: string) =>
			collect(handle, `[${site.toLowerCase()}]`)
		)
		.replace(URL, '[website]')
		.replace(INTL_PHONE, '[phone]')
		.replace(PHONE, '[phone]');

	const lines = text.split('\n').filter((l) => !NOT_A_NAME.test(l));
	const headline =
		headlineName(text.trimStart().split('\n', 1)[0], handles) ??
		// a title line came first, so the next line has to look like nothing but a name
		headlineName(lines.find((l) => l.trim()) ?? '', handles, true);
	for (const name of [extractName(lines), headline]) if (name) out = out.replaceAll(name, '[name]');
	return out;
}
