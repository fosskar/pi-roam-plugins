import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Message, UserMessage } from "@earendil-works/pi-roam/v1/worker";
import {
	type CachedRecall,
	extractQuery,
	findLatestUserMessage,
	formatRecall,
	injectRecall,
	injectRecalls,
	MAX_QUERY_CHARS,
	runSandRecall,
} from "../recall.ts";

function userMsg(content: UserMessage["content"], timestamp = 1000): UserMessage {
	return { role: "user", content, timestamp };
}

describe("findLatestUserMessage", () => {
	it("returns the last user message and its index", () => {
		const messages: Message[] = [
			userMsg("first question", 100),
			{
				role: "assistant",
				content: [{ type: "text", text: "answer" }],
				api: "anthropic-messages",
				provider: "anthropic",
				model: "test",
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				},
				stopReason: "stop",
				timestamp: 200,
			},
			userMsg("follow-up question", 300),
		];
		const found = findLatestUserMessage(messages);
		assert.equal(found?.index, 2);
		assert.equal(found?.message.timestamp, 300);
	});

	it("returns undefined when there are no user messages", () => {
		assert.equal(findLatestUserMessage([]), undefined);
	});
});

describe("extractQuery", () => {
	it("extracts text from a plain string user message", () => {
		assert.equal(
			extractQuery(userMsg("Check why TLS renewal fails on the mail server")),
			"Check why TLS renewal fails on the mail server",
		);
	});

	it("strips Pi Roam sender, chat, mention, and recalled_memories wrapper blocks", () => {
		const msg = userMsg([
			{ type: "text", text: '<sender kind="person" person="p1" name="Alex"/>' },
			{ type: "text", text: "<chat>earlier chatter</chat>" },
			{ type: "text", text: "How do we deploy the homelab gateway?" },
			{ type: "image", data: "AAAA", mimeType: "image/png" },
			{ type: "text", text: '<mention n="1" type="file">file body</mention>' },
			{ type: "text", text: "<recalled_memories>\n- old note\n</recalled_memories>" },
		]);
		assert.equal(extractQuery(msg), "How do we deploy the homelab gateway?");
	});

	it("strips an inline leading sender tag", () => {
		const msg = userMsg('<sender kind="person" person="p1" name="Alex"/>Fix the nix build');
		assert.equal(extractQuery(msg), "Fix the nix build");
	});

	it("skips empty, whitespace-only, very short, slash commands, and wrapper-only messages", () => {
		assert.equal(extractQuery(userMsg("")), undefined);
		assert.equal(extractQuery(userMsg("   \n\t  ")), undefined);
		assert.equal(extractQuery(userMsg("ok")), undefined);
		assert.equal(extractQuery(userMsg("y")), undefined);
		assert.equal(extractQuery(userMsg("/clear")), undefined);
		assert.equal(extractQuery(userMsg("/compact now")), undefined);
		assert.equal(
			extractQuery(
				userMsg([
					{ type: "text", text: '<sender kind="person" person="p1" name="Alex"/>' },
					{ type: "text", text: '<mention n="1" type="file">contents</mention>' },
				]),
			),
			undefined,
		);
	});

	it("does not skip file paths starting with a slash", () => {
		assert.equal(extractQuery(userMsg("/etc/hosts has a stale entry")), "/etc/hosts has a stale entry");
	});

	it("truncates long prompts to MAX_QUERY_CHARS", () => {
		const longText = "a".repeat(MAX_QUERY_CHARS + 500);
		const query = extractQuery(userMsg(longText));
		assert.equal(query?.length, MAX_QUERY_CHARS);
	});
});

describe("formatRecall", () => {
	it("returns undefined for empty or whitespace output", () => {
		assert.equal(formatRecall(""), undefined);
		assert.equal(formatRecall("  \n\t "), undefined);
	});

	it("preserves an existing <recalled_memories> block", () => {
		const block = "<recalled_memories>\n- [id=1] prefer jj over git\n</recalled_memories>";
		assert.equal(formatRecall(`  ${block}\n`), block);
	});

	it("wraps plain output in <recalled_memories>", () => {
		assert.equal(
			formatRecall("- [id=1] prefer jj over git\n"),
			"<recalled_memories>\n- [id=1] prefer jj over git\n</recalled_memories>",
		);
	});
});

describe("injectRecall and injectRecalls", () => {
	it("appends recalled memories without mutating the original message array or content", () => {
		const originalParts = [{ type: "text" as const, text: "hello world" }];
		const original: Message[] = [userMsg(originalParts, 1000)];
		const block = "<recalled_memories>\n- note\n</recalled_memories>";

		const updated = injectRecall(original, 0, block);
		assert.notEqual(updated, original);
		assert.equal(originalParts.length, 1);
		assert.equal(updated[0]?.role, "user");
		assert.deepEqual((updated[0] as UserMessage).content, [
			{ type: "text", text: "hello world" },
			{ type: "text", text: block },
		]);
	});

	it("injects string-content user messages as text parts", () => {
		const original: Message[] = [userMsg("hello world", 1000)];
		const block = "<recalled_memories>\n- note\n</recalled_memories>";
		const updated = injectRecall(original, 0, block);
		assert.deepEqual((updated[0] as UserMessage).content, [
			{ type: "text", text: "hello world" },
			{ type: "text", text: block },
		]);
	});

	it("injectRecalls matches by index and timestamp and returns undefined when nothing matches", () => {
		const messages: Message[] = [userMsg("hello world", 1000)];
		const stale = new Map<number, CachedRecall>([
			[0, { timestamp: 999, text: "<recalled_memories>\nx\n</recalled_memories>" }],
		]);
		assert.equal(injectRecalls(messages, stale), undefined);

		const fresh = new Map<number, CachedRecall>([
			[0, { timestamp: 1000, text: "<recalled_memories>\nx\n</recalled_memories>" }],
		]);
		const updated = injectRecalls(messages, fresh);
		assert.ok(updated !== undefined);
		assert.equal((updated[0] as UserMessage).content.length, 2);
	});
});

describe("runSandRecall", () => {
	it("passes JSON payload on stdin and returns formatted stdout", async () => {
		const script = [
			"let s = '';",
			"process.stdin.on('data', (d) => s += d);",
			"process.stdin.on('end', () => {",
			"  const payload = JSON.parse(s);",
			'  process.stdout.write("<recalled_memories>\\n- " + payload.session_id + ":" + payload.cwd + ":" + payload.prompt + "\\n</recalled_memories>\\n");',
			"});",
		].join(" ");
		const result = await runSandRecall(
			{ prompt: "deploy gateway", cwd: "/tmp", sessionId: "sess-1" },
			{ command: process.execPath, args: ["-e", script], checkCwdExists: () => true },
		);
		assert.equal(result, "<recalled_memories>\n- sess-1:/tmp:deploy gateway\n</recalled_memories>");
	});

	it("omits non-existent cwd so sand does not fail set_current_dir", async () => {
		const script = [
			"let s = '';",
			"process.stdin.on('data', (d) => s += d);",
			"process.stdin.on('end', () => {",
			"  const payload = JSON.parse(s);",
			"  process.stdout.write(payload.cwd === '' ? 'ok-empty-cwd' : 'bad-cwd');",
			"});",
		].join(" ");
		const result = await runSandRecall(
			{ prompt: "deploy gateway", cwd: "/does/not/exist/anywhere", sessionId: "sess-2" },
			{ command: process.execPath, args: ["-e", script], checkCwdExists: () => false },
		);
		assert.equal(result, "<recalled_memories>\nok-empty-cwd\n</recalled_memories>");
	});

	it("returns undefined when the hook outputs nothing", async () => {
		const result = await runSandRecall(
			{ prompt: "deploy gateway", sessionId: "sess-3" },
			{ command: process.execPath, args: ["-e", ""] },
		);
		assert.equal(result, undefined);
	});

	it("gracefully returns undefined on non-zero exit code", async () => {
		const result = await runSandRecall(
			{ prompt: "deploy gateway", sessionId: "sess-4" },
			{ command: process.execPath, args: ["-e", "process.exit(1)"] },
		);
		assert.equal(result, undefined);
	});

	it("gracefully returns undefined when binary is missing", async () => {
		const result = await runSandRecall(
			{ prompt: "deploy gateway", sessionId: "sess-5" },
			{ command: "definitely-not-a-real-sand-binary-xyz" },
		);
		assert.equal(result, undefined);
	});

	it("falls back to fallbackCommand when primary binary is ENOENT", async () => {
		const result = await runSandRecall(
			{ prompt: "deploy gateway", sessionId: "sess-6" },
			{
				command: "definitely-not-a-real-sand-binary-xyz",
				fallbackCommand: process.execPath,
				fallbackArgs: ["-e", "process.stdout.write('- fallback hit\\n')"],
			},
		);
		assert.equal(result, "<recalled_memories>\n- fallback hit\n</recalled_memories>");
	});

	it("gracefully returns undefined on timeout", async () => {
		const result = await runSandRecall(
			{ prompt: "deploy gateway", sessionId: "sess-7" },
			{ command: process.execPath, args: ["-e", "setTimeout(() => {}, 5000)"], timeoutMs: 50 },
		);
		assert.equal(result, undefined);
	});
});
