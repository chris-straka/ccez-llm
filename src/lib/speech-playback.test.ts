import { describe, expect, it, vi } from "vitest";
import { createSpeechPlayback } from "./speech-playback.svelte";
import { createReadAloud } from "./read-aloud";
import type { SpeakCallbacks } from "./voice";
import type { WakeLockRelease } from "./studyMedia";
import type { VoiceEngine } from "./settings";

function setup(voiceEngine: VoiceEngine = "web") {
	const report = vi.fn();
	const web: SpeakCallbacks[] = [];
	const native: SpeakCallbacks[] = [];
	const acquire = vi
		.fn<() => Promise<WakeLockRelease | null>>()
		.mockResolvedValue(null);
	const engine = {
		web: vi.fn((_text: string, _lang: unknown, cb: SpeakCallbacks) => {
			web.push(cb);
			return true;
		}),
		native: vi.fn((_text: string, _lang: unknown, cb: SpeakCallbacks) => {
			native.push(cb);
			return true;
		}),
		stop: vi.fn(),
		acquire
	};
	const settings = {
		voiceEngine,
		nativeVoiceId: "sample",
		voiceLang: "en-US",
		readerMode: "off" as const
	};
	const player = createSpeechPlayback(() => settings, report, engine);
	const hideMenu = vi.fn();
	const read = createReadAloud(player, {
		settings,
		openReader: vi.fn(),
		hideMenu,
		error: report
	});
	return { player, engine, report, web, native, read, hideMenu };
}

describe("speech playback", () => {
	it("rejects a stale end and late wake lock even when the owner is reused", async () => {
		const { player, engine, web } = setup();
		const old = { release: vi.fn() };
		const live = { release: vi.fn() };
		const advance = vi.fn();
		let resolve!: (lock: WakeLockRelease) => void;
		engine.acquire
			.mockImplementationOnce(
				() =>
					new Promise((done) => {
						resolve = done;
					})
			)
			.mockResolvedValueOnce(live);
		player.start("reader", "first", "en-US", { onNaturalEnd: advance });
		player.start("reader", "second", "en-US", { onNaturalEnd: advance });
		resolve(old);
		await Promise.resolve();
		web[0]!.onEnd?.();
		web[0]!.onNaturalEnd?.();
		expect(advance).not.toHaveBeenCalled();
		expect(old.release).toHaveBeenCalledOnce();
		expect(live.release).not.toHaveBeenCalled();
		expect(player.id).toBe("reader");
		web[1]!.onEnd?.();
		web[1]!.onNaturalEnd?.();
		expect(live.release).toHaveBeenCalledOnce();
		expect(advance).toHaveBeenCalledOnce();
		expect(player.id).toBeNull();
	});

	it("falls back once and waits for the web voice to finish", () => {
		const { player, native, web, report } = setup("native");
		const advance = vi.fn();
		player.start("selection", "bonjour", "fr-FR", {
			selection: "m1",
			onNaturalEnd: advance
		});
		native[0]!.onError?.("unavailable");
		native[0]!.onError?.("again");
		native[0]!.onEnd?.();
		native[0]!.onNaturalEnd?.();
		expect(web).toHaveLength(1);
		expect(report).toHaveBeenLastCalledWith(
			expect.stringContaining("Falling back")
		);
		expect(player.selection).toBe("m1");
		expect(advance).not.toHaveBeenCalled();
		web[0]!.onEnd?.();
		web[0]!.onNaturalEnd?.();
		expect(player.selection).toBeNull();
		expect(advance).toHaveBeenCalledOnce();
	});

	it("does not show banners for failed background readback", () => {
		const { player, native, web, report } = setup("native");
		const failed = vi.fn();
		player.start("a", "hello", "en-US", { quiet: true, onFailure: failed });
		native[0]!.onError?.("offline");
		web[0]!.onError?.("no engine");
		expect(failed).toHaveBeenCalledOnce();
		expect(report.mock.calls).toEqual([[null]]);
		expect(player.id).toBeNull();
	});

	it("treats an unavailable engine as a failed start", () => {
		const { player, engine, report } = setup();
		engine.web.mockReturnValue(false);
		expect(player.start("a", "read", "en-US")).toBe(false);
		expect(player.id).toBeNull();
		expect(report).toHaveBeenLastCalledWith(
			expect.stringContaining("No voices")
		);
	});

	it("stops a selection with its source and clears ownership when a whole message starts", () => {
		const { player } = setup();
		player.start("selection", "word", "en-US", { selection: "m1" });
		player.stopMessage("m2");
		expect(player.id).toBe("selection");
		player.stopMessage("m1");
		expect(player.id).toBeNull();
		player.start("selection", "quote", "en-US", { selection: "m1" });
		player.start("m2", "next", "en-US");
		expect(player.selection).toBeNull();
	});

	it("discards language detection after the source is removed or playback is stopped", async () => {
		const { player, web, read } = setup();
		const pending = read.speakQuote("hello", "a", true, "hello", "en-US");
		player.stopMessage("a");
		await pending;
		const another = read.speakQuote("bonjour", "b", true, "bonjour", "fr-FR");
		player.stop();
		await another;
		expect(web).toHaveLength(0);
	});

	it("plays only the latest selection and preserves a pinned menu", async () => {
		const { player, engine, read, hideMenu } = setup();
		await Promise.all([
			read.speakQuote("one", "a", true, "one", "en-US"),
			read.speakQuote("〜two〜", "b", true, "two", "en-US")
		]);
		expect(engine.web).toHaveBeenCalledOnce();
		expect(engine.web.mock.calls[0]?.[0]).toBe("two");
		expect(player.selection).toBe("b");
		expect(hideMenu).not.toHaveBeenCalled();
	});
});
