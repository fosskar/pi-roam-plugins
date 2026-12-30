// On a session's worker: recalls relevant long-term memories from sand before each main conversation request
// and injects them into the outbound request messages without mutating the stored transcript.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineExtension,
	GenerationTask,
	hook,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { sandRecallPlugin } from "./plugin.ts";
import { type CachedRecall, extractQuery, findLatestUserMessage, injectRecalls, runSandRecall } from "./recall.ts";

type ConversationRecallState = {
	readonly attempted: Set<string>;
	readonly injected: Map<number, CachedRecall>;
	hit: boolean;
};

export default defineFacet((host) => {
	contribute(host, sandRecallPlugin.id("recall"), (self) => {
		const sessionId = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const byConversation = new Map<ConversationId, ConversationRecallState>();

		self.contribute(HarnessPlugins, [
			defineExtension({
				name: sandRecallPlugin.id("recall"),
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async (request, api, context) => {
							const now = settings.value;
							if (now?.known !== true || api.conversationId !== conversationId(now.main)) {
								return undefined;
							}

							let state = byConversation.get(api.conversationId);
							if (state === undefined) {
								state = { attempted: new Set(), injected: new Map(), hit: false };
								byConversation.set(api.conversationId, state);
							}

							const latest = findLatestUserMessage(request.messages);
							if (latest !== undefined) {
								const key = `${latest.index}:${latest.message.timestamp}`;
								if (!state.attempted.has(key)) {
									state.attempted.add(key);
									if (!state.hit) {
										const query = extractQuery(latest.message);
										if (query !== undefined) {
											const open = harness.value;
											const cwd =
												open?.locations.value[now.main]?.folder ??
												now.conversations.get(now.main)?.location?.folder ??
												now.location?.folder;
											const recalled = await runSandRecall(
												{ prompt: query, cwd, sessionId },
												{ signal: context.abortSignal },
											);
											if (recalled !== undefined) {
												state.hit = true;
												state.injected.set(latest.index, {
													timestamp: latest.message.timestamp,
													text: recalled,
												});
											}
										}
									}
								}
							}

							const messages = injectRecalls(request.messages, state.injected);
							return messages === undefined ? undefined : { messages };
						},
					}),
				],
			}),
		]);
	});
});
