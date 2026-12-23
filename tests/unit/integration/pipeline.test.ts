import { describe, it, expect } from 'vitest';
import { parseJobDescription } from '$engine/job-parser/extractor';
import { parseResumeText } from '$engine/parser';
import { scoreResume } from '$engine/scorer/engine';
import type { ScoringInput } from '$engine/scorer/types';
import { SAMPLE_JD } from '$lib/sample-resume';

// scores for a given resume are a promise to users: history deltas compare them across releases.
// a change here has to be a decision, never a side effect of a refactor
describe('pinned scores', () => {
	const RESUME = `Jordan Whitfield
jordan@example.com | (416) 555-0142 | Toronto, ON

SUMMARY
Backend engineer with 6 years building payment systems.

EXPERIENCE
Senior Software Engineer at Northwind Payments
Jan 2021 - Present
- Led migration of 12 services from a monolith to Kubernetes, cutting deploy time 70%
- Reduced p99 latency by 38% across 10M+ requests per day
- Responsible for on-call rotation and incident reviews

Software Engineer at Contoso
Jun 2018 - Dec 2020
- Built a React and TypeScript dashboard used by 40 enterprise customers
- Worked on Postgres schema design

EDUCATION
Bachelor of Science in Computer Science, University of Waterloo
2014 - 2018
GPA: 3.7/4.0

SKILLS
JavaScript, TS, React, Node.js, AWS, Docker, k8s, PostgreSQL, Redis
`;

	// mirrors buildScoringInput in routes/scanner/+page.svelte
	function table(over: Partial<ScoringInput>) {
		const r = parseResumeText(RESUME).resume!;
		return scoreResume({
			resumeText: r.rawText,
			resumeSkills: r.skills,
			resumeSections: r.sections.map((s) => s.type),
			experienceBullets: r.experience.flatMap((e) => e.bullets),
			educationText: r.education.map((e) => e.rawText).join('\n'),
			...r.metadata,
			...over
		}).map(({ system, overallScore, passesFilter, breakdown: b }) =>
			[
				system,
				overallScore,
				passesFilter ? 'pass' : 'fail',
				b.formatting.score,
				b.keywordMatch.score,
				b.sections.score,
				b.experience.score,
				b.education.score
			].join(' ')
		);
	}

	it('general mode', () => {
		expect(table({})).toMatchInlineSnapshot(`
			[
			  "Workday 93 pass 91 100 100 89 90",
			  "Taleo 94 pass 91.5 100 100 89 90",
			  "SuccessFactors 94 pass 91.5 100 100 89 90",
			  "iCIMS 93 pass 94 100 100 89 90",
			  "Greenhouse 97 pass 96 100 100 89 90",
			  "Lever 97 pass 96.5 100 100 89 90",
			]
		`);
	});

	it('against a job description', () => {
		expect(table({ jobDescription: SAMPLE_JD })).toMatchInlineSnapshot(`
			[
			  "Workday 70 pass 91 23 100 89 90",
			  "Taleo 67 pass 91.5 23 100 89 90",
			  "SuccessFactors 74 pass 91.5 23 100 89 90",
			  "iCIMS 70 pass 94 23 100 89 90",
			  "Greenhouse 80 pass 96 29 100 89 90",
			  "Lever 81 pass 96.5 29 100 89 90",
			]
		`);
	});

	it('with every layout penalty and quirk applied', () => {
		const bad = { hasMultipleColumns: true, hasTables: true, hasImages: true, pageCount: 4 };
		expect(table({ jobDescription: SAMPLE_JD, ...bad })).toMatchInlineSnapshot(`
			[
			  "Workday 53 fail 55 23 100 89 90",
			  "Taleo 60 fail 57.5 23 100 89 90",
			  "SuccessFactors 66 pass 57.5 23 100 89 90",
			  "iCIMS 66 pass 70 23 100 89 90",
			  "Greenhouse 78 pass 80 29 100 89 90",
			  "Lever 80 pass 82.5 29 100 89 90",
			]
		`);
	});
});

describe('job description parser', () => {
	it('extracts skills from a tech JD', () => {
		const jd = `
			Senior Software Engineer at Google
			Requirements:
			- 5+ years experience in JavaScript, TypeScript, React
			- Experience with Node.js, AWS, Docker, Kubernetes
			- Bachelor's degree in Computer Science or related field
			Preferred:
			- Experience with GraphQL, Redis, PostgreSQL
			- Agile/Scrum methodology
		`;

		const parsed = parseJobDescription(jd);
		expect(parsed.extractedSkills.length).toBeGreaterThan(0);
		expect(parsed.requiredSkills.length).toBeGreaterThan(0);
		expect(parsed.experienceLevel).toBe('senior');
		expect(parsed.educationRequirement).toContain('Bachelor');
		expect(parsed.roleType).toBe('engineering');
	});

	it('extracts skills from a non-tech JD (nursing)', () => {
		const jd = `
			Registered Nurse - ICU
			Requirements:
			- Active RN license
			- 3+ years ICU/Critical Care experience
			- BLS and ACLS certification required
			- Bachelor of Science in Nursing (BSN)
			Preferred:
			- CCRN certification
			- Epic EMR experience
		`;

		const parsed = parseJobDescription(jd);
		expect(parsed.experienceLevel).toBe('mid');
		expect(parsed.roleType).toBe('healthcare');
	});

	it('extracts skills from a finance JD', () => {
		const jd = `
			Senior Financial Analyst
			Requirements:
			- CPA or CFA preferred
			- 5+ years in financial analysis or accounting
			- Advanced Excel, PowerPoint, SAP
			- MBA or Master's degree in Finance
		`;

		const parsed = parseJobDescription(jd);
		expect(parsed.experienceLevel).toBe('senior');
		expect(parsed.roleType).toBe('finance');
		expect(parsed.educationRequirement).toContain('Master');
	});
});
