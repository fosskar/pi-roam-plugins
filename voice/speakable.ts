// An answer's Markdown as text to speak, in pieces: the first is short, so the voice starts soon. Pure.

/** `markdown` as a person would read it out; `code` is said in place of a code block. */
export function speakable(markdown: string, code: string): string {
	return (
		markdown
			.replace(/^([ \t]*)(`{3,}|~{3,}).*\n[\s\S]*?(?:^\s*\2.*$|$(?![\s\S]))/gm, `\n${code}\n`)
			.replace(/<!--[\s\S]*?-->/g, "")
			// A table: its rule goes, its cells are listed.
			.replace(/^[ \t]*\|?[\s:|-]*-{3,}[\s:|-]*$/gm, "")
			.replace(
				/^\s*\|(.*)\|[ \t]*$/gm,
				(_row, cells: string) =>
					`${cells
						.split("|")
						.map((cell) => cell.trim())
						.join(", ")}.`,
			)
			.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
			.replace(/https?:\/\/([^\s/)>]+)[^\s)>]*/g, "$1")
			.replace(/`([^`]*)`/g, "$1")
			.replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, "$2")
			.replace(/(^|[\s(])[*_](?=\S)([^*_\n]*\S)[*_](?=[\s).,:;!?]|$)/gm, "$1$2")
			// A heading or a list item ends as a sentence does.
			.replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])\s+(.*?)[ \t]*$/gm, (_line, text: string) =>
				text === "" || /[.!?:;,]$/.test(text) ? text : `${text}.`,
			)
			.replace(/[ \t]+/g, " ")
			.replace(/\s*\n\s*/g, "\n")
			.trim()
	);
}

const FIRST = 120;
const LATER = 400;

/** `text` cut at sentences into what is spoken in one go each. */
export function pieces(text: string): readonly string[] {
	const sentences = text
		.split(/(?<=[.!?:…])\s+|\n+/)
		.flatMap((sentence) => sentence.match(new RegExp(`.{1,${LATER}}(?:\\s|$)|.{1,${LATER}}`, "gs")) ?? [])
		.map((sentence) => sentence.trim())
		.filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
	const found: string[] = [];
	for (const sentence of sentences) {
		const last = found.at(-1);
		const limit = found.length === 1 ? FIRST : LATER;
		if (last !== undefined && last.length + sentence.length < limit) found[found.length - 1] = `${last} ${sentence}`;
		else found.push(sentence);
	}
	return found;
}
