// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createReaderSession } from "./reader-session.svelte";

function setup(
	language: (text: string) => Promise<string> = async () => "en-US"
) {
	const ends: Array<() => void> = [];
	const speak = vi.fn((_text: string, _lang: string, end: () => void) => {
		ends.push(end);
	});
	const stop = vi.fn();
	const reader = createReaderSession(
		() => ({ readerMode: "follow", readerWords: 1 }),
		{ language, speak, stop }
	);
	return { reader, speak, stop, ends };
}

describe("reader session", () => {
	it("drops delayed language lookups after a new selection or close", async () => {
		let resolve!: (lang: string) => void;
		const { reader, speak } = setup((text) =>
			text === "new"
				? Promise.resolve("de-DE")
				: new Promise((done) => {
						resolve = done;
					})
		);
		const old = reader.open("old");
		await reader.open("new");
		resolve("fr-FR");
		await old;
		expect(speak).toHaveBeenCalledWith("new", "de-DE", expect.any(Function));
		const pending = reader.open("pending");
		reader.close();
		resolve("fr-FR");
		await pending;
		expect(reader.state).toBeNull();
		expect(speak).toHaveBeenCalledOnce();
	});

	it("advances only on the current phrase's natural end", async () => {
		const { reader, ends, stop } = setup();
		await reader.open("First phrase. Next sentence.");
		reader.step("tap");
		expect(stop).toHaveBeenCalledOnce();
		reader.step("tap");
		ends[0]!();
		expect(reader.state?.index).toBe(0);
		ends[1]!();
		expect(reader.state?.index).toBe(1);
		reader.step("next");
		ends[2]!();
		expect(reader.state?.index).toBe(2);
		reader.close();
		ends[3]!();
		expect(reader.state).toBeNull();
		expect(ends).toHaveLength(4);
	});

	it("keeps browser chords available and consumes bare keys and Escape", async () => {
		const { reader } = setup();
		await reader.open("One two");
		const press = (key: string, ctrlKey = false) => {
			const event = new KeyboardEvent("keydown", {
				key,
				ctrlKey,
				cancelable: true
			});
			reader.handleKey(event);
			return event.defaultPrevented;
		};
		expect(press("s", true)).toBe(false);
		expect(press("s")).toBe(true);
		expect(press("Enter")).toBe(true);
		expect(reader.state?.paused).toBe(true);
		expect(press("Escape")).toBe(true);
		expect(reader.state).toBeNull();
	});
});
