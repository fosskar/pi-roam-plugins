// On a session's worker: when the session's first request goes out, its model is also asked for a title, beside the
// answer and never in its way. The title replaces only the name Pi gave from the first message, so a name someone chose
// stays. An older session still named that way gets its title with its next message.
import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	reportError,
	until,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
	defineExtension,
	type EntryRecord,
	GenerationTask,
	type HookApi,
	hook,
	recordUsage,
	WorkerBusy,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { titlesPlugin } from "./plugin.ts";
import { firstWords, PROMPT, request, SHORT, titleIn } from "./title.ts";

/** The whole of it: Pi's own naming, then the model's answer. */
const LIMIT_MS = 60_000;
/** Room for a model that always thinks first. */
const MAX_TOKENS = 2000;

export default defineFacet((host) => {
	contribute(host, titlesPlugin.id("titles"), (self) => {
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		// Asked once per worker: a failure waits for the session's next start, never for every request.
		let asked = false;
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: titlesPlugin.id("titles"),
				hooks: [
					hook(GenerationTask, {
						beforeRequest: (_request, api) => {
							const open = harness.value;
							const now = settings.value;
							// The main conversation names the session; a subagent's doesn't.
							if (asked || open === undefined || now?.known !== true) return undefined;
							if (api.conversationId !== conversationId(now.main)) return undefined;
							asked = true;
							busy.set(1);
							void title(open, api)
								.catch((error) => reportError("session-titles: naming a session", error, BACKGROUND_CONTEXT))
								.finally(() => busy.set(0));
							return undefined;
						},
					}),
				],
			}),
		]);
	});
});

/** Asks for the title of `open`'s session and names it, unless it has a name of its own. */
async function title(open: OpenHarness, api: HookApi): Promise<void> {
	const here = open.objects?.here;
	if (here === undefined) return;
	const { context, cancel } = limited(BACKGROUND_CONTEXT, LIMIT_MS);
	try {
		const { items } = await api.entries({ order: "ascending" }, 20, undefined, context);
		const first = items.find((entry) => inputAuthor(entry) !== undefined);
		const said = first === undefined ? "" : saidIn(first);
		const words = firstWords(said);
		if (words.length <= SHORT) return;
		// Pi names the session from the message at about the same time: a name that is another one is somebody's.
		if (!(await namedBy(words))) return;
		const agent = await api.agent(context);
		const ref = agent.model;
		const model = ref === undefined ? undefined : api.models.getModel(ref.provider, ref.modelId);
		if (model === undefined) return;
		const answer = await api.models.completeSimple(
			model,
			{ systemPrompt: PROMPT, messages: [{ role: "user", content: request(said), timestamp: Date.now() }] },
			{ maxTokens: MAX_TOKENS, signal: context.abortSignal },
		);
		await open.durable.commit(
			(tx) => recordUsage(tx, api.conversationId, "models", `${model.provider}/${model.id}`, answer.usage),
			context,
		);
		if (answer.stopReason !== "stop")
			throw new Error(answer.errorMessage ?? `the model ended with ${answer.stopReason}`);
		const text = answer.content.map((part) => (part.type === "text" ? part.text : "")).join("");
		const name = titleIn(text);
		// Renamed by a person meanwhile: theirs stays.
		if (name === undefined || here.info.value.name !== words) return;
		await withTicks(here, "rename")?.setName({ name }, context);
	} finally {
		cancel();
	}

	/** Whether the session is, or within a few seconds becomes, named by `words`. */
	async function namedBy(words: string): Promise<boolean> {
		const wait = limited(context, 10_000);
		try {
			await until(here!.info, (info) => info.name === words, wait.context);
			return true;
		} catch {
			return false;
		} finally {
			wait.cancel();
		}
	}
}

/** `context` ended after `ms`, or by `cancel`. */
function limited(context: Context, ms: number): ReturnType<typeof withCancel> {
	const made = withCancel(context);
	const timer = setTimeout(() => made.cancel(new Error("session-titles: took too long")), ms);
	return {
		...made,
		cancel: (reason) => {
			clearTimeout(timer);
			made.cancel(reason);
		},
	};
}

/** What the sender of input `entry` said, without what Pi put around it. */
function saidIn(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return "";
	return saidParts<{ readonly type: string; readonly text?: string }>(content, entry)[0]?.text ?? "";
}
