import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INSTRUCTIONS, ORCHESTRATOR_SESSION_NAME, orchestratorInstructions } from "../worker.ts";

describe("orchestratorInstructions", () => {
	it("returns coordinator instructions for the main conversation of an Orchestrator session", () => {
		assert.equal(orchestratorInstructions(ORCHESTRATOR_SESSION_NAME, "conv-main", "conv-main"), INSTRUCTIONS);
	});

	it("returns undefined for subagent conversations in an Orchestrator session", () => {
		assert.equal(orchestratorInstructions(ORCHESTRATOR_SESSION_NAME, "conv-main", "conv-subagent"), undefined);
	});

	it("returns undefined when the main conversation id is not known yet", () => {
		assert.equal(orchestratorInstructions(ORCHESTRATOR_SESSION_NAME, undefined, "conv-main"), undefined);
	});

	it("returns undefined for sessions not named Orchestrator", () => {
		assert.equal(orchestratorInstructions("Coding", "conv-main", "conv-main"), undefined);
		assert.equal(orchestratorInstructions("orchestrator", "conv-main", "conv-main"), undefined);
		assert.equal(orchestratorInstructions(undefined, "conv-main", "conv-main"), undefined);
	});
});
