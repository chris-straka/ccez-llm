import { describe, it, expect } from "vitest";
import {
	submitAction,
	sendAction,
	composerLocked,
	commitEditTarget
} from "./submit";

describe("composerLocked", () => {
	it("waits for secure storage before locking", () => {
		expect(
			composerLocked({
				mock: false,
				keyless: false,
				keysLoaded: false,
				apiKey: ""
			})
		).toBe(false);
	});
});

describe("submitAction", () => {
	it("lets the annotation pill own Enter over everything", () => {
		expect(
			submitAction({
				annPopOpen: true,
				annEdit: false,
				canSubmit: true,
				sendGuardTripped: false,
				kind: "send"
			})
		).toBe("ignore");
		expect(
			submitAction({
				annPopOpen: true,
				annEdit: false,
				canSubmit: false,
				sendGuardTripped: false,
				kind: "stage"
			})
		).toBe("ignore");
	});

	it("holds the draft while a reply streams", () => {
		expect(
			submitAction({
				annPopOpen: false,
				annEdit: false,
				canSubmit: false,
				sendGuardTripped: false,
				kind: "send"
			})
		).toBe("ignore");
	});

	it("eats a bare double-Enter but never a stage", () => {
		expect(
			submitAction({
				annPopOpen: false,
				annEdit: false,
				canSubmit: true,
				sendGuardTripped: true,
				kind: "send"
			})
		).toBe("ignore");
		expect(
			submitAction({
				annPopOpen: false,
				annEdit: false,
				canSubmit: true,
				sendGuardTripped: true,
				kind: "stage"
			})
		).toBe("stage");
	});

	it("sends on a clean press and stages on Alt", () => {
		expect(
			submitAction({
				annPopOpen: false,
				annEdit: false,
				canSubmit: true,
				sendGuardTripped: false,
				kind: "send"
			})
		).toBe("send");
		expect(
			submitAction({
				annPopOpen: false,
				annEdit: false,
				canSubmit: true,
				sendGuardTripped: false,
				kind: "stage"
			})
		).toBe("stage");
	});
});

describe("sendAction", () => {
	it("drops gated sends even mid-edit", () => {
		expect(sendAction({ canSubmit: false, editing: true })).toBe("ignore");
		expect(sendAction({ canSubmit: false, editing: false })).toBe("ignore");
	});

	it("commits an open edit before resolving a provider", () => {
		expect(sendAction({ canSubmit: true, editing: true })).toBe("commit-edit");
		expect(sendAction({ canSubmit: true, editing: false })).toBe(
			"resolve-provider"
		);
	});
});

describe("commitEditTarget", () => {
	const messages = [
		{ role: "user", id: "u1" },
		{ role: "assistant", id: "a1" }
	];

	it("resolves the edited user message by id", () => {
		expect(commitEditTarget(messages, "u1")).toBe(0);
	});

	it("vanishes cleanly for null, missing, and non-user ids", () => {
		expect(commitEditTarget(messages, null)).toBeNull();
		expect(commitEditTarget(messages, undefined)).toBeNull();
		expect(commitEditTarget(messages, "gone")).toBeNull();
		expect(commitEditTarget(messages, "a1")).toBeNull();
	});
});
