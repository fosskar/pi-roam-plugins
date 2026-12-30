// Pure query extraction, formatting, message injection, and subprocess runner for sand memory recall.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { Message, TextContent, UserMessage } from "@earendil-works/pi-roam/v1/worker";

export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_QUERY_CHARS = 4000;
export const MIN_QUERY_CHARS = 3;
export const DEFAULT_HOOK_COMMAND = "sand-recall-hook";
export const FALLBACK_COMMAND = "sand";
export const FALLBACK_ARGS = ["hook", "recall"] as const;

const SENDER_TAG_ONLY = /^<sender\b[^>]*\/>$/;
const LEADING_SENDER_TAG = /^<sender\b[^>]*\/>\s*/;
const CHAT_BLOCK_ONLY = /^<chat\b[^>]*>[\s\S]*<\/chat>$/;
const MENTION_BLOCK_ONLY = /^<mention\b[^>]*>[\s\S]*<\/mention>$/;
const RECALLED_BLOCK_ONLY = /^<recalled_memories>[\s\S]*<\/recalled_memories>$/;
const RECALLED_BLOCK_GLOBAL = /<recalled_memories>[\s\S]*?<\/recalled_memories>/g;
const SLASH_COMMAND = /^\/[a-zA-Z][a-zA-Z0-9_-]*(?:$|\s)/;

export type RecallInput = {
	readonly prompt: string;
	readonly cwd?: string;
	readonly sessionId: string;
};

export type RecallOptions = {
	readonly command?: string;
	readonly args?: readonly string[];
	readonly fallbackCommand?: string;
	readonly fallbackArgs?: readonly string[];
	readonly timeoutMs?: number;
	readonly signal?: AbortSignal;
	readonly checkCwdExists?: (path: string) => boolean;
};

export type CachedRecall = {
	readonly timestamp: number;
	readonly text: string;
};

/** Finds the last user message and its index in `messages`. */
export function findLatestUserMessage(
	messages: readonly Message[],
): { readonly index: number; readonly message: UserMessage } | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if (message?.role === "user") return { index: i, message };
	}
	return undefined;
}

/** Extracts a clean recall query from a user message, or `undefined` when it should be skipped. */
export function extractQuery(message: UserMessage): string | undefined {
	const rawParts =
		typeof message.content === "string"
			? [message.content]
			: message.content.filter((part): part is TextContent => part.type === "text").map((part) => part.text);

	const kept: string[] = [];
	for (const raw of rawParts) {
		const trimmed = raw.trim();
		if (!trimmed) continue;
		if (
			SENDER_TAG_ONLY.test(trimmed) ||
			CHAT_BLOCK_ONLY.test(trimmed) ||
			MENTION_BLOCK_ONLY.test(trimmed) ||
			RECALLED_BLOCK_ONLY.test(trimmed)
		) {
			continue;
		}
		const cleaned = trimmed.replace(LEADING_SENDER_TAG, "").replace(RECALLED_BLOCK_GLOBAL, "").trim();
		if (cleaned) kept.push(cleaned);
	}

	const query = kept.join("\n").trim();
	if (query.length < MIN_QUERY_CHARS) return undefined;
	if (SLASH_COMMAND.test(query)) return undefined;
	return query.length > MAX_QUERY_CHARS ? query.slice(0, MAX_QUERY_CHARS) : query;
}

/** Normalizes raw stdout from the recall command into a `<recalled_memories>` block, or `undefined` if empty. */
export function formatRecall(raw: string): string | undefined {
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	if (trimmed.startsWith("<recalled_memories>") && trimmed.endsWith("</recalled_memories>")) {
		return trimmed;
	}
	return `<recalled_memories>\n${trimmed}\n</recalled_memories>`;
}

/** Returns a new messages array with `recall` appended to the user message at `index`. */
export function injectRecall(messages: readonly Message[], index: number, recall: string): readonly Message[] {
	const text = recall.trim();
	if (!text || index < 0 || index >= messages.length) return messages;
	const target = messages[index];
	if (target?.role !== "user") return messages;

	const appended: TextContent = { type: "text", text };
	const content: UserMessage["content"] =
		typeof target.content === "string"
			? [{ type: "text", text: target.content }, appended]
			: [...target.content, appended];

	const next = messages.slice();
	next[index] = { ...target, content };
	return next;
}

/** Injects all matching cached recalls by index and timestamp, returning `undefined` when nothing changes. */
export function injectRecalls(
	messages: readonly Message[],
	recalls: ReadonlyMap<number, CachedRecall>,
): readonly Message[] | undefined {
	if (recalls.size === 0) return undefined;
	let next: Message[] | undefined;
	for (const [index, entry] of recalls) {
		const target = messages[index];
		if (target?.role !== "user" || target.timestamp !== entry.timestamp) continue;
		if (next === undefined) next = messages.slice();
		const appended: TextContent = { type: "text", text: entry.text };
		const content: UserMessage["content"] =
			typeof target.content === "string"
				? [{ type: "text", text: target.content }, appended]
				: [...target.content, appended];
		next[index] = { ...target, content };
	}
	return next;
}

/** Runs `sand-recall-hook` (falling back to `sand hook recall`) and returns formatted memories, or `undefined` on any failure. */
export async function runSandRecall(input: RecallInput, options: RecallOptions = {}): Promise<string | undefined> {
	const prompt = input.prompt.trim();
	const sessionId = input.sessionId.trim();
	if (!prompt || !sessionId) return undefined;

	const checkCwdExists = options.checkCwdExists ?? existsSync;
	const cwd = input.cwd && checkCwdExists(input.cwd) ? input.cwd : "";
	const payload = JSON.stringify({ prompt, cwd, session_id: sessionId });
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	const envCommand = process.env.SAND_RECALL_HOOK?.trim();
	const primaryCommand = options.command ?? (envCommand || DEFAULT_HOOK_COMMAND);
	const primaryArgs = options.args ?? [];
	const allowFallback = options.fallbackCommand !== undefined || (options.command === undefined && !envCommand);
	const fallbackCommand = options.fallbackCommand ?? FALLBACK_COMMAND;
	const fallbackArgs = options.fallbackArgs ?? FALLBACK_ARGS;

	try {
		const stdout = await execWithStdin(primaryCommand, primaryArgs, payload, timeoutMs, options.signal);
		return formatRecall(stdout);
	} catch (error) {
		if (!allowFallback || !isNotFoundError(error)) return undefined;
	}

	try {
		const stdout = await execWithStdin(fallbackCommand, fallbackArgs, payload, timeoutMs, options.signal);
		return formatRecall(stdout);
	} catch {
		return undefined;
	}
}

function isNotFoundError(error: unknown): boolean {
	return (
		typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT"
	);
}

function execWithStdin(
	command: string,
	args: readonly string[],
	stdin: string,
	timeoutMs: number,
	signal?: AbortSignal,
): Promise<string> {
	return new Promise<string>((resolve, reject) => {
		const child = execFile(command, args, { timeout: timeoutMs, signal, maxBuffer: 1024 * 1024 }, (error, stdout) => {
			if (error) reject(error);
			else resolve(stdout);
		});
		child.stdin?.on("error", () => {});
		child.stdin?.end(stdin);
	});
}
