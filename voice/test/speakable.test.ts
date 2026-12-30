// An answer as text to speak: no Markdown signs, no code, and pieces that keep every word.
import assert from "node:assert/strict";
import { it } from "node:test";
import { pieces, speakable } from "../speakable.ts";

const spoken = (markdown: string) => speakable(markdown, "Here is some code.");

it("reads words, not signs", () => {
	assert.equal(
		spoken(
			"## Next\n\n**nixbox** needs a _reboot_, see [the page](https://a.example/x) and `uptime`.\n\n- one\n- two!",
		),
		"Next.\nnixbox needs a reboot, see the page and uptime.\none.\ntwo!",
	);
	assert.equal(spoken("a_file_name and 2 * 3 * 4"), "a_file_name and 2 * 3 * 4");
	assert.equal(spoken("See https://git.example/a/b?c=d now"), "See git.example now");
});

it("says that code is left out, also of a block that never ends", () => {
	assert.equal(spoken("Run:\n\n```sh\nrm -rf /tmp/x\n```\n\nDone."), "Run:\nHere is some code.\nDone.");
	assert.equal(spoken("Run:\n\n```sh\nrm -rf /tmp/x\n"), "Run:\nHere is some code.");
});

it("reads a table's cells", () => {
	assert.equal(spoken("| Host | Disk |\n|---|---|\n| nixbox | 49% |"), "Host, Disk.\nnixbox, 49%.");
});

it("starts with a short piece and loses nothing", () => {
	const text = Array.from({ length: 40 }, (_, index) => `This is sentence number ${index} of a long answer.`).join(
		" ",
	);
	const found = pieces(text);
	assert.ok((found[0]?.length ?? 0) <= 120);
	assert.ok(found.every((piece) => piece.length <= 400));
	assert.equal(found.join(" "), text);
	assert.equal(pieces("x".repeat(900)).join(""), "x".repeat(900));
	assert.deepEqual(pieces("---\n…"), []);
});
