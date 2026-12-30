// Streaming sentence chunker and English/German stop-command matching.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isStopCommand, SpeechChunker } from "../chunker.ts";

const CODE = "Code block omitted.";

it("emits completed sentences incrementally without duplicates", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("Hello "), []);
	assert.deepEqual(chunker.push("Hello world."), []);
	assert.deepEqual(chunker.push("Hello world. How"), ["Hello world."]);
	// Re-pushing identical text never duplicates.
	assert.deepEqual(chunker.push("Hello world. How"), []);
	assert.deepEqual(chunker.push("Hello world. How are you?\nFine"), ["How are you?"]);
	assert.deepEqual(chunker.flush(), ["Fine"]);
	// Flushing twice emits nothing further.
	assert.deepEqual(chunker.flush(), []);
});

it("emits multiple sentences from a single push and handles all sentence endings", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("First! Second? Third… Fourth: Fifth. Tail"), [
		"First!",
		"Second?",
		"Third…",
		"Fourth:",
		"Fifth.",
	]);
	assert.deepEqual(chunker.flush(), ["Tail"]);
});

it("emits on paragraph breaks and strips Markdown formatting", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("## Summary\n\n**All good** on [the host](https://a.example/x). "), [
		"Summary.",
		"All good on the host.",
	]);
	assert.deepEqual(chunker.flush(), []);
});

it("holds back unclosed code fences until closed or flushed", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("Run this:\n\n```sh\necho hi. echo bye.\n"), ["Run this:"]);
	// Still inside the unclosed fence: nothing emitted even with sentence punctuation inside.
	assert.deepEqual(chunker.push("Run this:\n\n```sh\necho hi. echo bye.\necho more! "), []);
	// Closing fence arrives with a newline: emits placeholder once.
	assert.deepEqual(chunker.push("Run this:\n\n```sh\necho hi. echo bye.\necho more! \n```\nDone"), [CODE]);
	assert.deepEqual(chunker.flush(), ["Done"]);
});

it("emits the code placeholder when flushing an unclosed code fence", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("Look\n```ts\nconst x = 1;"), ["Look"]);
	assert.deepEqual(chunker.flush(), [CODE]);
	assert.deepEqual(chunker.flush(), []);
});

it("does not split inside inline code, links, or numbered list markers", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("Run `a. b` now. "), ["Run a. b now."]);
	assert.deepEqual(chunker.push("Run `a. b` now. See [Dr. Smith](https://example.com/a.b) soon. "), [
		"See Dr. Smith soon.",
	]);
	assert.deepEqual(
		chunker.push("Run `a. b` now. See [Dr. Smith](https://example.com/a.b) soon. \n1. First item\n\n2. Second"),
		["First item."],
	);
	assert.deepEqual(chunker.flush(), ["Second."]);
});

it("keeps quotes and closing formatting attached to the sentence", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push('He said "Done." **Next!** End'), ['He said "Done."', "Next!"]);
	assert.deepEqual(chunker.flush(), ["End"]);
});

it("resets cleanly between messages", () => {
	const chunker = new SpeechChunker(CODE);

	assert.deepEqual(chunker.push("One. Two"), ["One."]);
	chunker.reset();
	assert.deepEqual(chunker.push("Fresh start. "), ["Fresh start."]);
	assert.deepEqual(chunker.flush(), []);
});

it("matches English and German stop commands ignoring case and punctuation", () => {
	for (const cmd of [
		"stop",
		"Stop!",
		"STOPP.",
		"Be quiet!",
		"quiet...",
		"Shut up.",
		"never mind,",
		"Cancel!",
		"Halt!",
		"Aufhören!",
		"Hör auf.",
		"ruhig",
		"Leise!",
		"  sei leise! ",
		"abbrechen",
	]) {
		assert.equal(isStopCommand(cmd), true, `expected stop command: ${cmd}`);
	}

	for (const normal of [
		"",
		"...",
		"Can you explain how to stop nginx?",
		"Please don't cancel the build yet.",
		"Warum ist der Lüfter so leise?",
		"Tell me more about quiet mode.",
	]) {
		assert.equal(isStopCommand(normal), false, `expected normal speech: ${normal}`);
	}
});
