// Streaming sentence chunker for live TTS and stop-command detection. Pure.
import { speakable } from "./speakable.ts";

const HAS_SPOKEN = /[\p{L}\p{N}]/u;
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})/;
const SENTENCE_END = /[.!?:…]/;
const CLOSING_PUNCT = /["'”’)\]*_~]/;
const WHITESPACE = /\s/;
const LIST_NUMBER_LINE = /^[ \t]*\d+$/;
const MIN_FIRST_CLAUSE_CHARS = 50;

const STOP_COMMANDS = new Set([
	// English
	"stop",
	"be quiet",
	"quiet",
	"shut up",
	"never mind",
	"nevermind",
	"cancel",
	"hold on",
	"wait",
	"silence",
	"enough",
	"stop talking",
	"please stop",
	"ok stop",
	"okay stop",
	// German
	"stopp",
	"halt",
	"aufhören",
	"hör auf",
	"hoer auf",
	"ruhig",
	"leise",
	"sei ruhig",
	"sei leise",
	"schon gut",
	"egal",
	"abbrechen",
	"warte",
	"moment",
	"genug",
	"bitte aufhören",
	"bitte stopp",
	"bitte stop",
	"ok stopp",
]);

/** True when `text` is a short interruption / stop command in English or German. */
export function isStopCommand(text: string): boolean {
	const normalized = text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
	return normalized.length > 0 && STOP_COMMANDS.has(normalized);
}

/** Finds the opening of the first fenced code block in `text`, or `undefined`. */
function findFenceOpen(text: string): { start: number; lineEnd: number; char: string; count: number } | undefined {
	let offset = 0;
	while (offset <= text.length) {
		const nl = text.indexOf("\n", offset);
		const lineEnd = nl === -1 ? text.length : nl + 1;
		const line = text.slice(offset, nl === -1 ? text.length : nl);
		const match = FENCE_OPEN.exec(line);
		if (match !== null) {
			const marker = match[1]!;
			return { start: offset, lineEnd, char: marker[0]!, count: marker.length };
		}
		if (nl === -1) break;
		offset = lineEnd;
	}
	return undefined;
}

/** Finds the end index (past the closing fence line) of a fenced code block starting at `from`. */
function findFenceClose(
	text: string,
	from: number,
	char: string,
	count: number,
	allowEof: boolean,
): number | undefined {
	const closePattern = new RegExp(`^[ \\t]*${char === "`" ? "`" : "~"}{${count},}[ \\t]*$`);
	let offset = from;
	while (offset <= text.length) {
		const nl = text.indexOf("\n", offset);
		if (nl === -1 && !allowEof) return undefined;
		const lineEnd = nl === -1 ? text.length : nl + 1;
		const line = text.slice(offset, nl === -1 ? text.length : nl);
		if (closePattern.test(line)) return lineEnd;
		if (nl === -1) break;
		offset = lineEnd;
	}
	return undefined;
}

/** Finds the first safe sentence or paragraph cut index in `text` (which has no code fences), or `-1`. */
function findSentenceBoundary(text: string): number {
	let inInlineCode = false;
	let inHtmlComment = false;
	let bracketDepth = 0;
	let parenDepth = 0;
	let lineStart = 0;

	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;

		if (inHtmlComment) {
			if (text.startsWith("-->", i)) {
				inHtmlComment = false;
				i += 2;
			}
			continue;
		}
		if (!inInlineCode && text.startsWith("<!--", i)) {
			inHtmlComment = true;
			i += 3;
			continue;
		}
		if (ch === "`") {
			inInlineCode = !inInlineCode;
			continue;
		}
		if (inInlineCode) {
			if (ch === "\n") lineStart = i + 1;
			continue;
		}

		if (ch === "[") {
			bracketDepth++;
			continue;
		}
		if (ch === "]" && bracketDepth > 0) {
			bracketDepth--;
			continue;
		}
		if (ch === "(" && bracketDepth === 0 && i > 0 && text[i - 1] === "]") {
			parenDepth++;
			continue;
		}
		if (ch === ")" && parenDepth > 0) {
			parenDepth--;
			continue;
		}

		// Paragraph break (\n\n or \r\n\r\n)
		if (ch === "\n") {
			if (bracketDepth === 0 && parenDepth === 0) {
				let j = i + 1;
				while (j < text.length && (text[j] === " " || text[j] === "\t" || text[j] === "\r")) j++;
				if (j < text.length && text[j] === "\n") {
					let end = j + 1;
					while (end < text.length && (text[end] === "\n" || text[end] === "\r")) end++;
					return end;
				}
			}
			lineStart = i + 1;
			continue;
		}

		// Sentence-ending punctuation followed by optional closing quotes/formatting and whitespace
		if (bracketDepth === 0 && parenDepth === 0 && SENTENCE_END.test(ch)) {
			// Skip numbered list markers such as "1. "
			if (ch === "." && LIST_NUMBER_LINE.test(text.slice(lineStart, i))) continue;

			let j = i + 1;
			while (j < text.length && CLOSING_PUNCT.test(text[j]!)) j++;
			if (j < text.length && WHITESPACE.test(text[j]!)) {
				let end = j + 1;
				while (end < text.length && (text[end] === " " || text[end] === "\t")) end++;
				return end;
			}
		}
	}

	return -1;
}

/**
 * Finds the first safe clause cut index (`, `, `; `, ` — `, ` – `, ` - `) in `text`
 * once at least `MIN_FIRST_CLAUSE_CHARS` speakable characters have accumulated, or `-1`.
 */
function findClauseBoundary(text: string, codePlaceholder: string): number {
	let inInlineCode = false;
	let inHtmlComment = false;
	let bracketDepth = 0;
	let parenDepth = 0;
	let lineStart = 0;

	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;

		if (inHtmlComment) {
			if (text.startsWith("-->", i)) {
				inHtmlComment = false;
				i += 2;
			}
			continue;
		}
		if (!inInlineCode && text.startsWith("<!--", i)) {
			inHtmlComment = true;
			i += 3;
			continue;
		}
		if (ch === "`") {
			inInlineCode = !inInlineCode;
			continue;
		}
		if (inInlineCode) {
			if (ch === "\n") lineStart = i + 1;
			continue;
		}

		if (ch === "[") {
			bracketDepth++;
			continue;
		}
		if (ch === "]" && bracketDepth > 0) {
			bracketDepth--;
			continue;
		}
		if (ch === "(" && bracketDepth === 0 && i > 0 && text[i - 1] === "]") {
			parenDepth++;
			continue;
		}
		if (ch === ")" && parenDepth > 0) {
			parenDepth--;
			continue;
		}
		if (ch === "\n") {
			lineStart = i + 1;
			continue;
		}

		if (bracketDepth !== 0 || parenDepth !== 0) continue;

		let end = -1;
		if (ch === "," || ch === ";") {
			let j = i + 1;
			while (j < text.length && CLOSING_PUNCT.test(text[j]!)) j++;
			if (j < text.length && WHITESPACE.test(text[j]!)) {
				end = j + 1;
				while (end < text.length && (text[end] === " " || text[end] === "\t")) end++;
			}
		} else if (
			(ch === "—" || ch === "–" || ch === "-") &&
			i > 0 &&
			(text[i - 1] === " " || text[i - 1] === "\t") &&
			i + 1 < text.length &&
			WHITESPACE.test(text[i + 1]!) &&
			(ch !== "-" || text.slice(lineStart, i).trim().length > 0)
		) {
			end = i + 2;
			while (end < text.length && (text[end] === " " || text[end] === "\t")) end++;
		}

		if (end !== -1) {
			const candidate = speakable(text.slice(0, end), codePlaceholder).replace(/\s+/g, " ").trim();
			if (candidate.length >= MIN_FIRST_CLAUSE_CHARS) return end;
		}
	}

	return -1;
}

/**
 * Incrementally turns cumulative streaming Markdown into spoken sentences so TTS can start
 * speaking early sentences while later ones are still being generated.
 */
export class SpeechChunker {
	readonly #codePlaceholder: string;
	#cursor = 0;
	#lastMarkdown = "";
	#emittedAny = false;

	constructor(codePlaceholder: string) {
		this.#codePlaceholder = codePlaceholder;
	}

	/** Feeds the full cumulative assistant Markdown so far and returns any newly completed sentences. */
	push(fullMarkdown: string): readonly string[] {
		if (fullMarkdown.length < this.#cursor) {
			// Defensive: if a caller feeds a shorter string without calling reset(), restart cleanly.
			this.reset();
		}
		this.#lastMarkdown = fullMarkdown;
		return this.#drain(false);
	}

	/** Emits any remaining buffered text when the assistant message finishes. */
	flush(): readonly string[] {
		return this.#drain(true);
	}

	/** Clears all buffered state for a new message. */
	reset(): void {
		this.#cursor = 0;
		this.#lastMarkdown = "";
		this.#emittedAny = false;
	}

	#drain(flushing: boolean): readonly string[] {
		const emitted: string[] = [];

		while (this.#cursor < this.#lastMarkdown.length) {
			const remaining = this.#lastMarkdown.slice(this.#cursor);
			const fence = findFenceOpen(remaining);

			// If a code fence starts right here, wait for its close (or emit placeholder on flush).
			if (fence !== undefined && fence.start === 0) {
				const hasBody = fence.lineEnd < remaining.length || remaining.endsWith("\n");
				const closeEnd = hasBody
					? findFenceClose(remaining, fence.lineEnd, fence.char, fence.count, flushing)
					: undefined;
				if (closeEnd !== undefined) {
					this.#emitClean(this.#codePlaceholder, emitted);
					this.#cursor += closeEnd;
					continue;
				}
				if (flushing) {
					this.#emitClean(this.#codePlaceholder, emitted);
					this.#cursor = this.#lastMarkdown.length;
				}
				break;
			}

			// Text before any upcoming code fence.
			const plain = fence !== undefined ? remaining.slice(0, fence.start) : remaining;
			const cut = findSentenceBoundary(plain);
			if (cut !== -1) {
				this.#emitMarkdown(plain.slice(0, cut), emitted);
				this.#cursor += cut;
				continue;
			}

			// A code fence is a block boundary: emit all text before it immediately.
			if (fence !== undefined) {
				this.#emitMarkdown(plain, emitted);
				this.#cursor += fence.start;
				continue;
			}

			// For the first chunk only, cut early at a clause boundary once enough speakable text has arrived.
			if (!flushing && !this.#emittedAny) {
				const clauseCut = findClauseBoundary(plain, this.#codePlaceholder);
				if (clauseCut !== -1) {
					this.#emitMarkdown(plain.slice(0, clauseCut), emitted);
					this.#cursor += clauseCut;
					continue;
				}
			}

			// No boundary yet. If flushing, emit whatever remains.
			if (flushing) {
				this.#emitMarkdown(plain, emitted);
				this.#cursor = this.#lastMarkdown.length;
			}
			break;
		}

		return emitted;
	}

	#emitMarkdown(markdown: string, out: string[]): void {
		const cleaned = speakable(markdown, this.#codePlaceholder);
		this.#emitClean(cleaned, out);
	}

	#emitClean(text: string, out: string[]): void {
		const trimmed = text.replace(/\s+/g, " ").trim();
		if (HAS_SPOKEN.test(trimmed)) {
			out.push(trimmed);
			this.#emittedAny = true;
		}
	}
}
