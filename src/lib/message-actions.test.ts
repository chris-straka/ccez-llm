import { describe, it, expect } from "vitest";
import { rerunIndexFor, trimWarning } from "./message-actions";

describe("rerunIndexFor", () => {
	const messages = [
		{ role: "user" },
		{ role: "assistant" },
		{ role: "user" },
		{ role: "assistant" }
	];
	it("reruns your message itself, a reply from the turn it answered", () => {
		expect(rerunIndexFor(messages, 2, false)).toBe(2);
		expect(rerunIndexFor(messages, 3, false)).toBe(2);
		expect(rerunIndexFor(messages, 1, false)).toBe(0);
	});
	it("does nothing mid-send, off the list, or with no turn above", () => {
		expect(rerunIndexFor(messages, 3, true)).toBeNull();
		expect(rerunIndexFor(messages, 9, false)).toBeNull();
		expect(rerunIndexFor([{ role: "assistant" }], 0, false)).toBeNull();
	});
});

it("distinguishes a missing trim target from a reply with nothing above it", () => {
	const rows = [{ role: "assistant" }, { role: "user" }, { role: "assistant" }];
	expect(trimWarning(rows, -1)).toBe(
		"Hover an assistant message to trim above it."
	);
	expect(trimWarning(rows, 1)).toBe(trimWarning(rows, -1));
	expect(trimWarning(rows, 0)).toBe("Nothing above to trim.");
	expect(trimWarning(rows, 2)).toBeNull();
});
