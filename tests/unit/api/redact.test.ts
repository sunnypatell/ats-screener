import { describe, expect, it } from 'vitest';
import { SKILLS_TAXONOMY } from '$engine/nlp';
import { redactContactDetails } from '../../../src/routes/api/analyze/redact';

const resume = `Jordan Avery Whitfield
jordan.whitfield.dev@example.com | (416) 555-0142 | linkedin.com/in/jordan-whitfield | https://github.com/jwhitfield | Toronto, ON

EXPERIENCE
Senior Software Engineer, Northwind Payments, Jan 2021 - Present
- Cut p99 latency 38% across 10M+ requests/day, saving $1,200,000 over 2019-2021
- Shipped C++17 (2019-2021) and Python 3.12 services; GPA 3.8/4.0

REFERENCES
Jane Doe, jane.doe@corp.example.org, +44 20 7946 0958

Jordan Avery Whitfield - page 2`;

describe('redactContactDetails', () => {
	const out = redactContactDetails(resume);

	it('removes every direct identifier, including third-party references', () => {
		for (const pii of [
			'Jordan Avery Whitfield',
			'jordan.whitfield.dev@example.com',
			'555-0142',
			'jordan-whitfield',
			'jwhitfield',
			'jane.doe@corp.example.org',
			'7946 0958'
		]) {
			expect(out, pii).not.toContain(pii);
		}
	});

	it('leaves typed placeholders so contact info still reads as present', () => {
		expect(out.split('\n')[0]).toBe('[name]');
		expect(out.split('\n')[1]).toBe('[email] | [phone] | [linkedin] | [github] | Toronto, ON');
		expect(out).toContain('[name] - page 2');
	});

	it('keeps dates, metrics, versions and location the scorer depends on', () => {
		for (const kept of [
			'Jan 2021 - Present',
			'38%',
			'10M+',
			'$1,200,000',
			'2019-2021',
			'C++17 (2019-2021)',
			'Python 3.12',
			'GPA 3.8/4.0',
			'Toronto, ON'
		]) {
			expect(out, kept).toContain(kept);
		}
	});

	it('matches the common north american phone formats', () => {
		for (const phone of [
			'416-555-0142',
			'416.555.0142',
			'4165550142',
			'+1 416 555 0142',
			'1 (416) 555-0142'
		]) {
			expect(redactContactDetails(`call ${phone} today`), phone).toBe('call [phone] today');
		}
	});

	it('replaces links written without a scheme, but not bare domains', () => {
		expect(redactContactDetails('x\nwww.janedoe.com/cv | janedoe.dev | ASP.NET')).toBe(
			'x\n[website] | janedoe.dev | ASP.NET'
		);
	});

	// linkedin percent-encodes accents in the address it copies
	it.each([
		'linkedin.com/in/jos%C3%A9-garc%C3%ADa-12345/',
		'https://www.linkedin.com/in/josé-garcía',
		'linkedin.com/mwlite/in/jane-doe',
		'linkedin.com/pub/jane-doe',
		'josé@garcía.com',
		'j.müller@straße.de'
	])('takes the whole of an address with accents (%s)', (address) => {
		expect(redactContactDetails(`EXPERIENCE\n${address} | Berlin`)).toMatch(
			/^EXPERIENCE\n\[(linkedin|email)\] \| Berlin$/
		);
	});

	it('keeps text without spaces that touches an address', () => {
		expect(redactContactDetails('EXPERIENCE\n熟悉Python请联系zhang@qq.com谢谢')).toBe(
			'EXPERIENCE\n熟悉Python请联系[email]谢谢'
		);
		expect(redactContactDetails('EXPERIENCE\n作品github.com/zhangwei包含三个项目')).toBe(
			'EXPERIENCE\n作品[github]包含三个项目'
		);
	});

	it('finds the real name when a title line comes first', () => {
		const titled =
			'Software Engineer\nPriya Raman\npriya@example.com\n\nEXPERIENCE\n- built things';
		expect(redactContactDetails(titled)).toBe(
			'Software Engineer\n[name]\n[email]\n\nEXPERIENCE\n- built things'
		);
	});

	it('leaves a resume with no contact details untouched', () => {
		const plain = 'EXPERIENCE\n- Led a team of 5 from 2018 to 2022\n\nSKILLS\nGo, SQL';
		expect(redactContactDetails(plain)).toBe(plain);
	});

	// quadratic patterns took tens of seconds here and froze every other scan on the instance
	it('stays linear on long unbroken runs', () => {
		const runs = ['a'.repeat(50_000), 'x' + '-'.repeat(49_998) + 'x', 'A '.repeat(25_000)];
		const start = performance.now();
		for (const run of runs) expect(redactContactDetails(run)).toBe(run);
		expect(performance.now() - start).toBeLessThan(1000);
	});
});

describe('names in a headline', () => {
	// no address in here, so these lines are judged by the word lists alone
	const REST = '\nEXPERIENCE\n- Built things';
	const redactFirstLine = (line: string) => redactContactDetails(`${line}\n${REST}`).split('\n')[0];

	it.each([
		['José García', '[name]'],
		['Zoë Müller', '[name]'],
		['Nguyễn Văn An', '[name]'],
		['Иван Петров', '[name]'],
		['王伟', '[name]'],
		['Jane O’Brien', '[name]'],
		['Jane Doe, PhD', '[name], PhD'],
		['Jane Doe, MBA, CPA', '[name], MBA, CPA'],
		['Dr. Søren Ångström, M.D.', 'Dr. [name], M.D.'],
		['Jane Doe (She/Her)', '[name] (She/Her)'],
		['Jane Doe | Toronto, ON', '[name] | Toronto, ON'],
		['Jane Doe | Software Engineer', '[name] | Software Engineer'],
		['JANE DOE | SOFTWARE ENGINEER', '[name] | SOFTWARE ENGINEER'],
		['Jane Doe ● Berlin', '[name] ● Berlin'],
		['Jane Doe – jane@x.com', '[name] – [email]']
	])('%s', (line, expected) => {
		expect(redactFirstLine(line)).toBe(expected);
	});

	// a wrong name is deleted from the whole resume, so these must reach the scorer as written
	it.each([
		'Registered Nurse | BLS, ACLS',
		'Machine Learning, Python, SQL',
		'Data Science | Python | SQL',
		'Tech Lead | Acme',
		'Staff Accountant (CPA)',
		'San Francisco - CA',
		'Thunder Bay - ON P7B 1A1',
		'Silver Spring, MD',
		'Senior Software Engineer',
		'Curriculum Vitae',
		'Core Competencies | Leadership',
		'Développeur Web | Paris',
		'Northwind Traders | Jan 2021 - Present',
		'个人简历',
		'Compétences Techniques',
		'Jane | Toronto, ON'
	])('leaves "%s" and still finds the name below it', (line) => {
		const out = redactContactDetails(`${line}\nMaria Lopez\n${REST}`).split('\n');
		expect(out.slice(0, 2)).toEqual([line, '[name]']);
	});

	it('never takes a skill the scorer knows', () => {
		for (const skill of SKILLS_TAXONOMY.flatMap((c) => c.skills)) {
			const line = `${skill.replace(/\b[a-z]/g, (c) => c.toUpperCase())} | Acme`;
			expect(redactFirstLine(line)).toBe(line);
		}
	});

	it('checks a headline no list knows against the addresses in the resume', () => {
		const first = (line: string, address: string) =>
			redactContactDetails(`${line}\n${address}\n${REST}`).split('\n')[0];
		expect(first('Court Reporter | Boston', 'maria.lopez@gmail.com')).toBe(
			'Court Reporter | Boston'
		);
		expect(first('Mail Carrier | Boston', 'maria.lopez@gmail.com')).toBe('Mail Carrier | Boston');
		expect(first('Jürgen Müller | Berlin', 'j.mueller@web.de')).toBe('[name] | Berlin');
		expect(first('Jane Doe | Berlin', 'LinkedIn.com/in/janedoe')).toBe('[name] | Berlin');
		expect(first('Jane Doe, LCSW', 'jdoe@gmail.com')).toBe('[name], LCSW');
		// a known credential is proof enough
		expect(first('Jane Doe, PhD', 'sunny99@gmail.com')).toBe('[name], PhD');
	});

	it('looks past a title line for a name on its own', () => {
		expect(redactContactDetails(`Software Engineer\nJosé García\n${REST}`)).toContain('\n[name]\n');
		const employer = `Software Engineer\nAcme Rockets | Toronto\n${REST}`;
		expect(redactContactDetails(employer)).toContain('Acme Rockets | Toronto');
	});

	it('replaces the name everywhere it repeats', () => {
		const out = redactContactDetails(`José García, PhD\n${REST}\nJosé García - page 2`);
		expect(out).not.toContain('García');
	});
});
