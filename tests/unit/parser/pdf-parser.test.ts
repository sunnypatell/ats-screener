import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { jsPDF } from 'jspdf';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseResume } from '$engine/parser';

beforeAll(async () => {
	// sets a vite-only worker url on load, so it has to run before the override
	await import('$engine/parser/pdf-parser');
	const worker = 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
	pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
		createRequire(import.meta.url).resolve(worker)
	).href;
});

async function parse(draw: (doc: jsPDF) => void) {
	const doc = new jsPDF({ unit: 'pt' });
	doc.setFontSize(10);
	draw(doc);
	const result = await parseResume(new File([doc.output('arraybuffer')], 'cv.pdf'));
	expect(result.errors).toEqual([]);
	return result.resume!;
}

describe('parseResume: real pdf bytes through pdf.js', () => {
	it('rebuilds lines in reading order across pages, whatever order they were drawn in', async () => {
		const resume = await parse((doc) => {
			doc.text('- Cut p99 latency 38%', 40, 160);
			doc.text('Jan 2021 - Present', 40, 140);
			doc.text('Jordan Whitfield', 40, 40);
			doc.text('jordan@example.com', 40, 60);
			doc.text('Toronto, ON', 300, 60);
			doc.text('EXPERIENCE', 40, 100);
			doc.text('Software Engineer at Acme', 40, 120);
			doc.addPage();
			doc.text('SKILLS', 40, 40);
			doc.text('Go, SQL', 40, 60);
		});
		expect(resume.lines).toEqual([
			'Jordan Whitfield',
			'jordan@example.com Toronto, ON',
			'EXPERIENCE',
			'Software Engineer at Acme',
			'Jan 2021 - Present',
			'- Cut p99 latency 38%',
			'SKILLS',
			'Go, SQL'
		]);
		expect(resume.metadata).toMatchObject({
			fileType: 'pdf',
			pageCount: 2,
			hasMultipleColumns: false,
			hasTables: false,
			hasImages: false
		});
		expect(resume.experience[0]).toMatchObject({
			title: 'Software Engineer',
			company: 'Acme',
			bullets: ['Cut p99 latency 38%']
		});
	});

	it('flags two-column and table layouts', async () => {
		const row = (doc: jsPDF, i: number, xs: number[]) =>
			xs.forEach((x) => doc.text(`cell ${i}`, x, 40 + i * 14));
		const columns = await parse((doc) => {
			for (let i = 0; i < 15; i++) row(doc, i, [40, 340]);
		});
		expect(columns.metadata).toMatchObject({ hasMultipleColumns: true, hasTables: false });
		const table = await parse((doc) => {
			for (let i = 0; i < 5; i++) row(doc, i, [40, 160, 280]);
		});
		expect(table.metadata).toMatchObject({ hasMultipleColumns: false, hasTables: true });
	});
});

describe('parseResume: files it refuses', () => {
	it('names an unsupported type and reports a corrupt pdf without throwing', async () => {
		expect((await parseResume(new File(['x'], 'cv.pages'))).errors[0]).toContain('unsupported');
		const corrupt = await parseResume(new File(['not a pdf'], 'cv.pdf'));
		expect(corrupt).toMatchObject({ success: false, resume: null });
		expect(corrupt.errors[0]).toMatch(/^failed to parse PDF/);
	});
});

describe('parseResume: pdf.js cleanup', () => {
	it('stops the worker after a good and a corrupt pdf, and a failing stop changes neither', async () => {
		const stop = vi.spyOn(pdfjs.PDFWorker.prototype, 'destroy').mockImplementation(() => {
			throw new Error('stop failed');
		});
		const good = await parse((doc) => doc.text('Jordan Whitfield', 40, 40));
		expect(good.lines).toEqual(['Jordan Whitfield']);
		const corrupt = await parseResume(new File(['not a pdf'], 'cv.pdf'));
		expect(corrupt.errors[0]).toContain('Invalid PDF structure');
		expect(stop).toHaveBeenCalledTimes(2);
		stop.mockRestore();
	});
});
