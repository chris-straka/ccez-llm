import { describe, expect, it, vi } from "vitest";
import { createMicrophone } from "./microphone.svelte";
import type {
	NativeDictateOutcome,
	startNativeDictation
} from "./nativeDictate";
import type { dictateOnce } from "./voice";

function setup() {
	const native = vi.fn<typeof startNativeDictation>();
	const web = vi.fn<typeof dictateOnce>();
	const error = vi.fn();
	const mic = createMicrophone(
		{ language: () => "fr-FR", dismiss: vi.fn(), error },
		{ native, web, shell: () => false }
	);
	return { mic, native, web, error };
}

// Let both the native startup and any queued successor settle.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("shared microphone", () => {
	it("stops a dismissed note's late handle before starting the composer", async () => {
		const { mic, native } = setup();
		const note = vi.fn(),
			composer = vi.fn(),
			oldStop = vi.fn(),
			stop = vi.fn();
		let resolve!: (value: NativeDictateOutcome) => void;
		native
			.mockImplementationOnce(
				() =>
					new Promise((done) => {
						resolve = done;
					})
			)
			.mockResolvedValueOnce({ kind: "started", stop });
		mic.start("note", note);
		mic.stop("note");
		mic.start("composer", composer);
		expect(native).toHaveBeenCalledOnce();
		native.mock.calls[0]?.[1]?.onFinal?.("late");
		resolve({ kind: "started", stop: oldStop });
		await settle();
		expect(oldStop).toHaveBeenCalledOnce();
		expect(native).toHaveBeenCalledTimes(2);
		expect(mic.active).toBe("composer");
		expect(note).not.toHaveBeenCalled();
		native.mock.calls[1]?.[1]?.onFinal?.("bonjour");
		expect(composer).toHaveBeenCalledWith("bonjour");
		expect(stop).toHaveBeenCalledOnce();
		expect(mic.active).toBeNull();
	});

	it("does not resurrect an early final result when startup completes", async () => {
		const { mic, native } = setup();
		const result = vi.fn(),
			stop = vi.fn();
		native.mockResolvedValue({ kind: "started", stop });
		mic.start("note", result);
		const callbacks = native.mock.calls[0]?.[1];
		callbacks?.onFinal?.("text");
		callbacks?.onFinal?.("duplicate");
		await settle();
		expect(result).toHaveBeenCalledOnce();
		expect(stop).toHaveBeenCalledOnce();
		expect(mic.active).toBeNull();
	});

	it("reports native denial once without trying the web microphone", async () => {
		const { mic, native, web, error } = setup();
		const failed = vi.fn();
		native.mockResolvedValue({ kind: "error", message: "permission denied" });
		mic.start("conversation", vi.fn(), failed);
		await settle();
		expect(error.mock.calls).toEqual([["permission denied"]]);
		expect(failed).toHaveBeenCalledOnce();
		expect(web).not.toHaveBeenCalled();
	});

	it("falls back to web dictation and ignores results after a second tap", async () => {
		const { mic, native, web } = setup();
		const result = vi.fn(),
			stop = vi.fn();
		native.mockResolvedValue({ kind: "fallback" });
		web.mockReturnValue(stop);
		mic.toggle("composer", result);
		await settle();
		expect(web.mock.calls[0]?.[0]).toBe("fr-FR");
		expect(mic.active).toBe("composer");
		mic.toggle("composer", result);
		web.mock.calls[0]?.[1]("stale");
		expect(stop).toHaveBeenCalledOnce();
		expect(result).not.toHaveBeenCalled();
	});
});
