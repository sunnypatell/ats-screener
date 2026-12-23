import type { ParsedResume, ParseResult } from '$engine/parser/types';

// tracks uploaded file, parsed data, and parsing status
class ResumeStore {
	file = $state<File | null>(null);
	parseResult = $state<ParseResult | null>(null);
	isParsing = $state(false);
	error = $state<string | null>(null);

	get resume(): ParsedResume | null {
		return this.parseResult?.resume ?? null;
	}

	get isReady(): boolean {
		return this.parseResult?.success === true && this.resume !== null;
	}

	get warnings(): string[] {
		return this.parseResult?.warnings ?? [];
	}

	setFile(file: File) {
		this.file = file;
		this.parseResult = null;
		// an older parse may still be running, its caller drops the result
		this.isParsing = false;
		this.error = null;
	}

	startParsing() {
		this.isParsing = true;
		this.error = null;
	}

	finishParsing(result: ParseResult) {
		this.parseResult = result;
		this.isParsing = false;
		if (!result.success) {
			this.error = result.errors.join('; ');
		}
	}

	// alternate to setFile + parse: takes the result of parseResumeText on pasted text
	setText(result: ParseResult) {
		this.file = null;
		this.error = null;
		this.finishParsing(result);
	}

	setError(message: string) {
		this.error = message;
		this.isParsing = false;
	}

	reset() {
		this.file = null;
		this.parseResult = null;
		this.isParsing = false;
		this.error = null;
	}
}

export const resumeStore = new ResumeStore();
