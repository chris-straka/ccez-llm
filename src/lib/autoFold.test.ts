import { describe, expect, it } from "vitest";
import { autoFoldPlan } from "./autoFold";

const thread = [
	{ id: "u1", role: "user" },
	{ id: "a1", role: "assistant" },
	{ id: "u2", role: "user" },
	{ id: "a2", role: "assistant" }
];
const none = new Set<string>();

describe("autoFoldPlan", () => {
	it("keeps a message open while a note on it waits for its answer", () => {
		const roles = { user: false, assistant: true };
		const first = autoFoldPlan(thread, roles, none, none, none);
		const sent = [
			...thread,
			{ id: "u3", role: "user" },
			{ id: "a3", role: "assistant" }
		];
		const waiting = autoFoldPlan(
			sent,
			roles,
			first.seen,
			new Set(["a1"]),
			new Set(["a1"]),
			first.round,
			new Set(["a2"])
		);
		expect(waiting.fold).toEqual([]);
		// The answer lands mid-round: the message stays put under the reader.
		const answered = autoFoldPlan(
			sent,
			roles,
			waiting.seen,
			new Set(["a1"]),
			new Set(["a1"]),
			waiting.round
		);
		expect(answered.fold).toEqual([]);
		// The next send folds it.
		const later = [
			...sent,
			{ id: "u4", role: "user" },
			{ id: "a4", role: "assistant" }
		];
		expect(
			autoFoldPlan(
				later,
				roles,
				answered.seen,
				new Set(["a1"]),
				new Set(["a1"]),
				answered.round
			).fold
		).toEqual(["a2", "a3"]);
	});

	it("gives back what it folded when its role switches off", () => {
		const first = autoFoldPlan(
			thread,
			{ user: false, assistant: true },
			none,
			none,
			none
		);
		const off = autoFoldPlan(
			thread,
			{ user: false, assistant: false },
			first.seen,
			new Set(["a1"]),
			new Set(["a1"])
		);
		expect(off.release).toEqual(["a1"]);
		expect(off.seen.has("a1")).toBe(false);
	});

	it("skips messages that rest folded on their own", () => {
		const withOpener = [{ id: "n", role: "user", selfFolded: true }, ...thread];
		const plan = autoFoldPlan(
			withOpener,
			{ user: true, assistant: false },
			none,
			none,
			none
		);
		expect(plan.fold).toEqual(["u1"]);
	});
});
