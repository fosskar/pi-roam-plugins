// The agent's commands that wait for a person's yes: `clan machines update`, `clan vars generate`, and a
// machine restarted or switched off. Every other one runs at once. Pure: the worker's gate decides with it, the tests call it. It reads a command as a shell would,
// also inside `bash -c "…"` or over ssh, so one that only mentions them (a search, `last reboot`) runs.

export type Verdict = { readonly ask: false } | { readonly ask: true; readonly what: string };

const RUNS: Verdict = { ask: false };

/** The Clan commands, anywhere in a text: for a command line this can't read as a shell does. */
const CLAN = /\bclan\s(?:[^;&|\n]*\s)?(?:(?:machines|m)\s+(?:-\S+\s+)*update|(?:vars|v)\s+(?:-\S+\s+)*generate)\b/;

/** A restart or a switch-off where a command starts: at the start, after a separator, `sudo`, `-c` or ssh's host. */
const POWER =
	/(?:^|[;&|\n(`]|\bsudo\s|\s-c\s|\bssh\s(?:-\S+\s+)*\S+\s(?:--\s+)?)\s*['"]?(?:\S*\/)?(?:(?:reboot|poweroff|halt|shutdown)\b(?![-\w.])|systemctl\s(?:(?:-[HM]|--(?:host|machine))\s+\S+\s+|-\S+\s+)*(?:(?:soft-)?reboot|poweroff|halt|kexec)\b)/;

/** Whether `text` holds one of them at all. */
export const mentionsGated = (text: string): boolean => CLAN.test(text) || POWER.test(text);

/** Whether `command` waits for a yes, and what it does in a few words. */
export function verdictOf(command: string): Verdict {
	const lines = parse(command);
	if (lines === undefined) {
		const power = POWER.exec(command)?.[0];
		if (power !== undefined) return { ask: true, what: /reboot|kexec/.test(power) ? "Reboot" : "Shut down" };
		return CLAN.test(command) ? { ask: true, what: "Run a Clan command" } : RUNS;
	}
	for (const words of lines) {
		const verdict = verdictOfWords(words);
		if (verdict.ask) return verdict;
	}
	return RUNS;
}

/** Commands that take the two as text. */
const TAKES_TEXT = new Set(["echo", "printf", "rg", "grep", "git", "man", "which", "type"]);

function verdictOfWords(words: readonly string[]): Verdict {
	if (TAKES_TEXT.has(words[0] ?? "")) return RUNS;
	const power = powerOf(unwrapped(words));
	if (power !== undefined) return { ask: true, what: power };
	// A shell given its command as one word, or as what is left of it once `clan ssh` took the quotes: `bash -c reboot`.
	const [shell = "", ...given] = unwrapped(words);
	const taken = given.findIndex((word) => /^-\w*c$/.test(word));
	if (/(?:^|\/)(?:ba|z|da|fi)?sh$/.test(shell) && taken >= 0) return verdictOf(given.slice(taken + 1).join(" "));
	const remote = remoteOf(words);
	if (remote !== undefined) {
		const there = verdictOf(remote.command);
		return there.ask && (there.what === "Reboot" || there.what === "Shut down")
			? { ask: true, what: `${there.what} ${remote.host}` }
			: there;
	}
	const at = words.findIndex((word) => /(?:^|[/#])clan(?:-cli)?$/.test(word));
	if (at >= 0) {
		const own = clanVerdict(words.slice(at + 1));
		if (own.ask) return own;
	}
	if (words[0] === "xargs") {
		const named = words.findIndex((word) => /^(?:reboot|poweroff|halt|shutdown)$/.test(word));
		if (named > 0) return { ask: true, what: powerOf(words.slice(named)) ?? "Shut down" };
	}
	// A command within a word: `bash -c "clan machines update nixbox"`.
	for (const word of words) {
		if (!/\s/.test(word) || !mentionsGated(word)) continue;
		const inner = verdictOf(word);
		if (inner.ask) return inner;
	}
	return RUNS;
}

const base = (word: string) => word.replace(/^.*\//, "");

/** The options of systemctl that take a value. */
const SYSTEMCTL_VALUED =
	/^(?:-[HMtnposP]|--(?:host|machine|type|property|lines|output|signal|state|root|image|image-policy|preset-mode|kill-whom?|what|job-mode|boot-loader-menu|boot-loader-entry|when|reboot-argument|capsule|timestamp|legend|message|check-inhibitors))$/;

function systemctlAction(args: readonly string[]): string {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i] ?? "";
		if (arg === "--") return args[i + 1] ?? "";
		if (!arg.startsWith("-")) return arg;
		if (SYSTEMCTL_VALUED.test(arg)) i++;
	}
	return "";
}

/** Whether a command restarts the machine it runs on, or switches it off; `undefined`: neither. */
function powerOf([path = "", ...args]: readonly string[]): "Reboot" | "Shut down" | undefined {
	if (args.includes("--help")) return undefined;
	const name = base(path);
	const does = name === "systemctl" ? systemctlAction(args) : name;
	if (/^(?:reboot|soft-reboot|kexec)$/.test(does)) return "Reboot";
	if (/^(?:poweroff|halt)$/.test(does)) return "Shut down";
	// `-c` cancels one, `--show` tells of one.
	if (name !== "shutdown" || args.includes("-c") || args.includes("--show")) return undefined;
	return args.some((arg) => /^(?:-\w*r\w*|--reboot)$/.test(arg)) ? "Reboot" : "Shut down";
}

/** The options of ssh that take a value. */
const SSH_VALUED = /^-[bcDEeFIiJLlmOopQRSWw]$/;

/** The global options of clan before its subcommand that take one value. */
const CLAN_VALUED = /^(?:-f|--flake|--flake-dir|--log-format|--store)$/;

/** What a command runs on a machine (`ssh host …`, `clan ssh host -c …`); `undefined` for one that runs here. */
function remoteOf(words: readonly string[]): { readonly host: string; readonly command: string } | undefined {
	const [first = "", ...after] = unwrapped(words);
	if (base(first) === "ssh") return sshOf(after);
	let clanArgs: readonly string[] | undefined;
	if (/(?:^|[/#])clan(?:-cli)?$/.test(first)) {
		clanArgs = after;
	} else if (base(first) === "nix" && after[0] === "run") {
		const clanAt = after.findIndex((word, index) => index > 0 && /(?:^|[/#])clan(?:-cli)?$/.test(word));
		if (clanAt > 0) {
			const tail = after.slice(clanAt + 1);
			clanArgs = tail[0] === "--" ? tail.slice(1) : tail;
		}
	}
	if (clanArgs === undefined) return undefined;
	let at = 0;
	while (clanArgs[at]?.startsWith("-")) {
		const flag = clanArgs[at] ?? "";
		if (flag === "--") {
			at++;
			break;
		}
		at += flag === "--option" ? 3 : CLAN_VALUED.test(flag) ? 2 : 1;
	}
	if (clanArgs[at] !== "ssh") return undefined;
	const rest = clanArgs.slice(at + 1);
	const split = rest.findIndex((word) => word === "-c" || word === "--remote-command" || word === "--");
	const host = rest.find((word, index) => !word.startsWith("-") && (split < 0 || index < split)) ?? "a machine";
	return { host, command: split < 0 ? "" : rest.slice(split + 1).join(" ") };
}

function sshOf(words: readonly string[]) {
	let at = 0;
	while (words[at]?.startsWith("-")) at += SSH_VALUED.test(words[at] ?? "") ? 2 : 1;
	const host = (words[at] ?? "a machine").replace(/^.*@/, "");
	const rest = words.slice(at + 1);
	return { host, command: (rest[0] === "--" ? rest.slice(1) : rest).join(" ") };
}

const SUDO_VALUED = /^(?:-[ughpCTUrtRD]|--(?:user|group|host|prompt|chdir))$/;
const ENV_VALUED = /^(?:-[uCS]|--(?:unset|chdir|split-string|block-signal|default-signal|ignore-signal|argv0))$/;
const TIMEOUT_VALUED = /^(?:-[sk]|--(?:signal|kill-after))$/;

function skipFlags(words: readonly string[], valued: RegExp): readonly string[] {
	let rest = words;
	while (rest[0]?.startsWith("-")) {
		if (rest[0] === "--") return rest.slice(1);
		rest = rest.slice(valued.test(rest[0]) ? 2 : 1);
	}
	return rest;
}

/** A command without what only wraps it: assignments, keywords, `sudo`, `env`, `timeout 5`, `nix develop -c`. */
function unwrapped(words: readonly string[]): readonly string[] {
	let rest = words;
	for (;;) {
		const [first = "", second = ""] = rest;
		if (/^[A-Za-z_]\w*=/.test(first) || /^(?:do|then|else|if|while|until|!|\{|\()$/.test(first)) {
			rest = rest.slice(1);
			continue;
		}
		const name = base(first);
		if (name === "sudo") {
			rest = skipFlags(rest.slice(1), SUDO_VALUED);
		} else if (name === "env") {
			rest = skipFlags(rest.slice(1), ENV_VALUED);
		} else if (name === "timeout") {
			rest = skipFlags(rest.slice(1), TIMEOUT_VALUED).slice(1);
		} else if (/^(?:time|nohup|exec)$/.test(name)) {
			rest = rest.slice(1);
		} else if (name === "nix" && (second === "develop" || second === "shell")) {
			const at = rest.findIndex((word) => word === "-c" || word === "--command");
			if (at < 0) return rest;
			rest = rest.slice(at + 1);
		} else return rest;
	}
}

/** What `clan` with these arguments does. */
function clanVerdict(args: readonly string[]): Verdict {
	if (args.includes("--help") || args.includes("-h")) return RUNS;
	const group = args.findIndex((arg) => /^(?:machines|m|vars|v)$/.test(arg));
	if (group < 0) return RUNS;
	const rest = args.slice(group + 1).filter((arg) => !arg.startsWith("-"));
	const machines = /^m/.test(args[group] ?? "");
	if (rest[0] !== (machines ? "update" : "generate")) return RUNS;
	const [, name, ...others] = rest;
	if (machines)
		return { ask: true, what: `Deploy ${name === undefined ? "every machine" : [name, ...others].join(", ")}` };
	return { ask: true, what: name === undefined ? "Generate vars" : `Generate vars for ${name}` };
}

/**
 * A command line's simple commands as their words, quotes taken off; `undefined` where it holds what this can't see
 * into (`$(…)`, a backtick, `<(…)`, a here-document, an open quote) or writes a file.
 */
export function parse(line: string): readonly (readonly string[])[] | undefined {
	const commands: string[][] = [];
	let words: string[] = [];
	let word: string | undefined;
	const endWord = () => {
		if (word !== undefined) words.push(word);
		word = undefined;
	};
	const endCommand = () => {
		endWord();
		if (words.length > 0) commands.push(words);
		words = [];
	};
	for (let at = 0; at < line.length; at++) {
		const char = line[at] ?? "";
		const next = line[at + 1];
		if (char === "'") {
			const end = line.indexOf("'", at + 1);
			if (end < 0) return undefined;
			word = (word ?? "") + line.slice(at + 1, end);
			at = end;
		} else if (char === '"') {
			word ??= "";
			for (at++; line[at] !== '"'; at++) {
				if (at >= line.length || line[at] === "`" || (line[at] === "$" && line[at + 1] === "(")) return undefined;
				if (line[at] === "\\" && /["\\$`]/.test(line[at + 1] ?? "")) at++;
				word += line[at];
			}
		} else if (char === "\\") {
			at++;
			if (next !== "\n") word = (word ?? "") + (next ?? "");
		} else if (char === "`" || (char === "$" && next === "(") || (char === "<" && (next === "(" || next === "<")))
			return undefined;
		else if (char === ">") {
			// Only where the output goes nowhere, or to the other stream, is nothing written.
			const target = /^>{1,2}\s*(?:\/dev\/null|&\d|&-)/.exec(line.slice(at));
			if (target === null) return undefined;
			if (word !== undefined && /^[\d&]$/.test(word)) word = undefined;
			at += target[0].length - 1;
		} else if (char === "&" && next === ">") {
			endWord();
			word = "&";
		} else if (/[;|&\n]/.test(char)) endCommand();
		else if (char === "(" || char === ")") endCommand();
		else if (/\s/.test(char)) endWord();
		else if (char === "#" && word === undefined) {
			const end = line.indexOf("\n", at);
			at = end < 0 ? line.length : end - 1;
		} else word = (word ?? "") + char;
	}
	endCommand();
	return commands;
}
