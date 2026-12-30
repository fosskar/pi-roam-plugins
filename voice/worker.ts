// The worker facet: tracks live voice mode per conversation and injects spoken-reply instructions into the prompt.
import { allow, constant, contribute, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { VoiceMode } from "./contract.ts";
import { voicePlugin } from "./plugin.ts";

const NOT_PERSON = deny("voice: only a person may change voice mode");

const VOICE_INSTRUCTIONS = [
	"The user is talking to you in live voice mode. Your replies are spoken aloud.",
	"- Reply in short, natural spoken sentences (1-3 sentences when possible).",
	"- Avoid Markdown formatting, bullet lists, tables, raw URLs, and code blocks unless explicitly asked.",
	"- Briefly announce long tool calls in a few words before running them.",
	"- Match the user's language (English or German).",
].join("\n");

export default defineFacet((host) => {
	const activeByConversation = new Map<ConversationKey, boolean>();
	const listenersByConversation = new Map<ConversationKey, Set<(active: boolean) => void>>();

	const setConversationActive = (conversation: ConversationKey, active: boolean) => {
		activeByConversation.set(conversation, active);
		const listeners = listenersByConversation.get(conversation);
		if (listeners !== undefined) {
			for (const notify of listeners) notify(active);
		}
	};

	host.serve(
		VoiceMode,
		({ conversation }, _principal, _admitted, self) => {
			const active = self.writable(activeByConversation.get(conversation) ?? false);
			const notify = (next: boolean) => active.set(next);

			self.open(
				async () => {
					let listeners = listenersByConversation.get(conversation);
					if (listeners === undefined) {
						listeners = new Set();
						listenersByConversation.set(conversation, listeners);
					}
					listeners.add(notify);
					active.set(activeByConversation.get(conversation) ?? false);
				},
				() => {
					const listeners = listenersByConversation.get(conversation);
					if (listeners === undefined) return;
					listeners.delete(notify);
					if (listeners.size === 0) listenersByConversation.delete(conversation);
				},
			);

			return {
				active: self.derive([active], ([value]) => value),
				set: async ({ active: next }) => {
					setConversationActive(conversation, next);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);

	contribute(host, voicePlugin.id("voice"), (self) => {
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: voicePlugin.id("voice"),
				sections: [
					{
						key: "voice",
						render: ({ conversationId: current }) => {
							for (const [key, isActive] of activeByConversation) {
								if (isActive && conversationId(key) === current) return VOICE_INSTRUCTIONS;
							}
							return undefined;
						},
					},
				],
			}),
		]);
	});
});
