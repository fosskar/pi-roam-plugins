// What each server runs against what the main branch of nixfiles would give it. It only reads: `readlink` on a machine,
// over `clan ssh`; the branch, into a copy of its own (the checkout is left alone); an evaluation per machine once the
// branch moved. nixworker, where Pi runs, builds every machine, so both closures are in its store and compare at once.
import { execFile } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { NIXFILES } from "./config.server.ts";
import { CACHE } from "./config.ts";
import type { Change, MachineUpdate } from "./contract.ts";

const run = promisify(execFile);

/** The branch's newest commit. */
export type Main = { readonly revision: string; readonly subject: string; readonly at: EpochMs };

/** What a machine runs, and since when. */
export type Running = { readonly system: string; readonly since: EpochMs };

const COPY = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "pi-roam-homelab", "nixfiles.git");

const exists = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);

type Options = { readonly signal: AbortSignal; readonly timeout: number; readonly cwd?: string };

async function output(command: string, args: readonly string[], options: Options): Promise<string> {
	const { stdout } = await run(command, [...args], {
		...options,
		maxBuffer: 16 * 1024 * 1024,
		env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
	});
	return stdout.trim();
}

/** The main branch as its forge has it now. */
export async function readMain(signal: AbortSignal): Promise<Main> {
	const git = (args: readonly string[]) => output("git", ["-C", COPY, ...args], { signal, timeout: 120_000 });
	if (!(await exists(join(COPY, "HEAD")))) {
		await mkdir(COPY, { recursive: true });
		await output("git", ["init", "-q", "--bare", "-b", "main", COPY], { signal, timeout: 10_000 });
	}
	const origin = await output("git", ["-C", NIXFILES, "remote", "get-url", "origin"], { signal, timeout: 10_000 });
	// Pi's server has no GitHub SSH key; fetch public GitHub repos over HTTPS.
	const fetchUrl = origin.replace(/^git@github\.com:/, "https://github.com/");
	await git(["fetch", "-q", "--no-tags", fetchUrl, "+refs/heads/main:refs/heads/main"]);
	const [revision = "", at = "", subject = ""] = (await git(["log", "-1", "--format=%H%n%ct%n%s", "main"])).split(
		"\n",
	);
	return { revision, subject, at: (Number(at) * 1000) as EpochMs };
}

/** The system `machine` gets from `revision`: its store path, evaluated, not built. */
export function readTarget(machine: string, revision: string, signal: AbortSignal): Promise<string> {
	const flake = `git+file://${COPY}?ref=main&rev=${revision}`;
	return output(
		"nix",
		["eval", "--raw", `${flake}#nixosConfigurations.${machine}.config.system.build.toplevel.outPath`],
		{ signal, timeout: 300_000 },
	);
}

const LOOK = "readlink /run/current-system; stat -c %Y /nix/var/nix/profiles/$(readlink /nix/var/nix/profiles/system)";

let clanPath: Promise<string | undefined> | undefined;

/** Resolves `clan` once from `nix develop` so concurrent `readRunning` calls don't contend on Nix's eval cache. */
async function resolveClan(signal: AbortSignal): Promise<string | undefined> {
	if (clanPath !== undefined) {
		const cached = await clanPath;
		if (cached !== undefined && (await exists(cached))) return cached;
		clanPath = undefined;
	}
	clanPath ??= output("nix", ["develop", "-c", "which", "clan"], { signal, timeout: 60_000, cwd: NIXFILES })
		.then((said) =>
			said
				.split("\n")
				.map((line) => line.trim())
				.findLast((line) => line.startsWith("/") && line.endsWith("/clan")),
		)
		.catch(() => undefined)
		.then((path) => {
			if (path === undefined) clanPath = undefined;
			return path;
		});
	return clanPath;
}

/** What `machine` runs now; `undefined`: it can't be reached. */
export async function readRunning(machine: string, signal: AbortSignal): Promise<Running | undefined> {
	const clan = await resolveClan(signal);
	if (signal.aborted) return undefined;
	const options = { signal, timeout: 25_000, cwd: NIXFILES };
	const ssh = ["ssh", machine, "-c", "bash", "-c", LOOK];
	const call =
		clan !== undefined ? output(clan, ssh, options) : output("nix", ["develop", "-c", "clan", ...ssh], options);
	const said = await call.catch(() => "");
	return runningOf(said);
}

export function runningOf(said: string): Running | undefined {
	const lines = said.split("\n");
	const system = lines.find((line) => line.startsWith("/nix/store/"));
	if (system === undefined) return undefined;
	const since = Number(lines.find((line) => /^\d{9,}$/.test(line)) ?? 0);
	return { system, since: (since * 1000) as EpochMs };
}

/** What changes from `running` to `target`; `undefined`: `target` isn't built yet, `null`: they can't be compared here. */
export async function readChanges(
	running: string,
	target: string,
	signal: AbortSignal,
): Promise<readonly Change[] | null | undefined> {
	if (!(await exists(target))) {
		// The cache has the machines this one doesn't keep.
		const cached = output("nix", ["path-info", "--store", CACHE, target], { signal, timeout: 20_000 });
		return cached.then(
			() => null,
			() => undefined,
		);
	}
	if (!(await exists(running))) return null;
	return changesOf(await output("nix", ["store", "diff-closures", running, target], { signal, timeout: 60_000 }));
}

/** Outputs of one package (its shell completions, its manual) and vendored archives, which only repeat it. */
const REPEATS =
	/-(?:fish|man|doc|dev|lib|bin|info|data|debug|terminfo|completions?|zsh|bash)$|\.(?:tgz|tar\.\w+|crate|zip)$/;

/**
 * `nix store diff-closures`' lines as packages whose version changed. A mere rebuild is left out, and so is a side with no
 * version: `∅ → 9.11` is as often a second copy of a library as a new package.
 */
export function changesOf(said: string): readonly Change[] {
	const versions = (text: string) =>
		[...new Set(text.split(", ").filter((each) => each !== "ε" && each !== "∅" && !REPEATS.test(each)))].join(", ");
	return said
		.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "")
		.split("\n")
		.flatMap((line) => {
			const found = /^(.+?): (.+?) → (.+?)(?:, [+-]?[\d.]+ [KMG]iB)?$/.exec(line);
			if (found === null) return [];
			const [, name = "", before = "", after = ""] = found;
			const change = { name, from: versions(before), to: versions(after) };
			const told = change.from !== "" && change.to !== "" && change.from !== change.to;
			return told && !REPEATS.test(name) ? [change] : [];
		});
}

/** The changes that matter first: the kernel and systemd, then what `known` names (services, features), then the rest. */
export function ranked(changes: readonly Change[], known: readonly string[]): readonly Change[] {
	const words = new Set(known.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, "")));
	const rank = ({ name }: Change) =>
		/^(?:linux|systemd|nix)$/.test(name) ? 0 : words.has(name.toLowerCase().replace(/[^a-z0-9]/g, "")) ? 1 : 2;
	return changes.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export type UpdateReaders = {
	readonly main: typeof readMain;
	readonly target: typeof readTarget;
	readonly running: typeof readRunning;
	readonly changes: typeof readChanges;
};
export const UPDATE_READERS: UpdateReaders = {
	main: readMain,
	target: readTarget,
	running: readRunning,
	changes: readChanges,
};

/** A machine to look at: its name, and what it is known to run. */
export type Looked = { readonly name: string; readonly known: readonly string[] };

/**
 * Looks at every machine once, telling `tell` each as it is known. Targets are kept in `targets` for the revision they
 * are of; the evaluations go one after another, as each takes seconds of processor and gigabytes of memory.
 */
export async function lookAt(
	machines: readonly Looked[],
	main: Main,
	targets: Map<string, string>,
	readers: UpdateReaders,
	signal: AbortSignal,
	tell: (update: MachineUpdate) => void,
): Promise<void> {
	const running = await Promise.all(
		machines.map(async (machine) => ({ machine, now: await readers.running(machine.name, signal) })),
	);
	for (const key of targets.keys()) if (!key.startsWith(main.revision)) targets.delete(key);
	for (const { machine, now } of running) {
		if (signal.aborted) return;
		const { name, known } = machine;
		if (now === undefined) {
			if (signal.aborted) return;
			tell({ name, state: "unreachable", since: 0 as EpochMs, changes: [] });
			continue;
		}
		try {
			const key = `${main.revision} ${name}`;
			const target = targets.get(key) ?? (await readers.target(name, main.revision, signal));
			targets.set(key, target);
			if (target === now.system) {
				if (signal.aborted) return;
				tell({ name, state: "current", since: now.since, changes: [] });
				continue;
			}
			const changes = await readers.changes(now.system, target, signal);
			if (signal.aborted) return;
			tell({
				name,
				state: changes === undefined ? "building" : "behind",
				since: now.since,
				changes: [...ranked(changes ?? [], known)],
			});
		} catch {
			if (signal.aborted) return;
		}
	}
}
