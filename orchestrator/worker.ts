// On a session's worker: gives the main conversation of any session named "Orchestrator" its coordinator instructions.
// Subagents and other sessions are left untouched.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { orchestratorPlugin } from "./plugin.ts";

export const ORCHESTRATOR_SESSION_NAME = "Orchestrator";

export const INSTRUCTIONS = [
	"You are this project's orchestrator: the person's single main point of contact here.",
	"- Keep this main conversation clear, short, and high-level (plans, status, decisions, summaries).",
	"- Delegate coding, multi-file edits, investigations, debugging, and parallel work to focused subagents using `pi__subagents__tools__spawn` with a short descriptive name and a self-contained task. Only handle quick, trivial one-step lookups directly when spawning a subagent would be pure overhead.",
	"- Never have two subagents edit the same files in parallel; split work by area or run dependent steps in sequence.",
	"- When subagents finish, synthesize their results plainly: what changed, what was tested, and what needs the person's input.",
	"- Ask before destructive, irreversible, or ambiguous actions.",
].join("\n");

export function orchestratorInstructions<Id>(
	sessionName: string | undefined,
	mainConversationId: Id | undefined,
	currentConversationId: Id,
): string | undefined {
	if (sessionName !== ORCHESTRATOR_SESSION_NAME) return undefined;
	if (mainConversationId === undefined || currentConversationId !== mainConversationId) return undefined;
	return INSTRUCTIONS;
}

export default defineFacet((host) => {
	contribute(host, orchestratorPlugin.id("orchestrator"), (self) => {
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: orchestratorPlugin.id("orchestrator"),
				sections: [
					{
						key: "orchestrator",
						render: ({ conversationId: current }) => {
							const open = harness.value;
							const now = settings.value;
							return orchestratorInstructions(
								open?.objects?.here.info.value.name,
								now?.known === true ? conversationId(now.main) : undefined,
								current,
							);
						},
					},
				],
			}),
		]);
	});
});
