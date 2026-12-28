import { afterEach, expect, it, vi } from "vitest";
import { defaultSettings } from "./settings";
import { createImageInput } from "./image-input.svelte";
import * as ocr from "./nativeOcr";
import * as screen from "./nativeCapture";
import { readImage } from "./image-recognition";

const image = {
	id: "photo",
	kind: "image",
	dataUrl: "data:image/png;base64,abc",
	mime: "image/png",
	text: null,
	name: "test.png",
	width: 10,
	height: 10,
	tokens: 30
} as const;
const result = (text: string, confidence: number) => ({
	text,
	confidence,
	lines: []
});
const full = { kind: "fullscreen" } as const;
function setup() {
	const finish = vi.fn();
	const host = {
		settings: defaultSettings(),
		language: "fr",
		editor: { focus: vi.fn(), insertText: vi.fn() },
		attachments: { clearError: vi.fn(), error: vi.fn() },
		progress: vi.fn(() => finish),
		persist: vi.fn(),
		toast: vi.fn(),
		error: vi.fn(),
		file: vi.fn()
	};
	vi.spyOn(ocr, "ocrSupported").mockResolvedValue(true);
	const native = vi
		.spyOn(ocr, "recognizeImageText")
		.mockResolvedValue(result("text", 1));
	const pixels = vi.spyOn(screen, "capturePixels").mockResolvedValue("abc");
	return { input: createImageInput(host), host, native, pixels, finish };
}
afterEach(() => {
	vi.restoreAllMocks();
});

it("claims a single attachment before probing and inserts only the better reading", async () => {
	const { input, host, native, finish } = setup();
	native
		.mockResolvedValueOnce(result("bon", 0.3))
		.mockResolvedValueOnce(result(" bonjour ", 0.98));
	const first = input.recognize(image);
	expect(input.busyId).toBe(image.id);
	await Promise.all([first, input.recognize(image)]);
	expect(native).toHaveBeenNthCalledWith(1, image.dataUrl, null);
	expect(native).toHaveBeenNthCalledWith(2, image.dataUrl, "fr");
	expect(host.editor.insertText).toHaveBeenCalledExactlyOnceWith("bonjour ");
	expect(host.file).not.toHaveBeenCalled();
	expect(finish).toHaveBeenCalledOnce();
	expect(input.busyId).toBeNull();
});

it("retries a different detected script for attachments only", async () => {
	vi.spyOn(ocr, "ocrSupported").mockResolvedValue(false);
	const fallback = vi
		.spyOn(ocr, "recognizeFallbackText")
		.mockResolvedValue(result("weak", 0.1))
		.mockResolvedValueOnce(result("weak", 0.1))
		.mockResolvedValueOnce(result("東京", 0.91));
	const detect = vi
		.spyOn(ocr, "detectFallbackScript")
		.mockResolvedValue({ langs: ["jpn", "eng"], script: "Japanese" });
	expect(await readImage("abc", "fr", "attachment")).toMatchObject({
		text: "東京"
	});
	expect(fallback).toHaveBeenLastCalledWith("abc", ["jpn", "eng"]);
	expect(await readImage("abc", "fr", "capture")).toMatchObject({
		text: "weak"
	});
	expect(detect).toHaveBeenCalledOnce();
});

it("stages weak captures even after a failed retry and files edits at most once", async () => {
	const { input, host, native, pixels } = setup();
	native
		.mockResolvedValueOnce(result("draft", 0.1))
		.mockRejectedValueOnce(new Error("retry unavailable"));
	await Promise.all([input.capture(full), input.capture(full)]);
	expect(pixels).toHaveBeenCalledOnce();
	expect(input.staged).toEqual({ text: "draft", confidence: 0.1 });
	expect(host.file).not.toHaveBeenCalled();
	input.confirm("correction");
	input.confirm("duplicate");
	expect(input.staged).toBeNull();
	expect(host.file).toHaveBeenCalledExactlyOnceWith("correction");
});

it("keeps disabled and cancelled captures quiet, then files a clear read directly", async () => {
	const { input, host, pixels } = setup();
	host.settings.captureEnabled = false;
	await input.capture(full);
	expect(pixels).not.toHaveBeenCalled();
	host.settings.captureEnabled = true;
	pixels.mockResolvedValueOnce(null);
	await input.capture({ kind: "interactive", mode: "area" });
	expect(host.error).not.toHaveBeenCalled();
	expect(host.progress).not.toHaveBeenCalled();
	await input.capture(full);
	expect(host.file).toHaveBeenCalledExactlyOnceWith("text");
	expect(host.editor.insertText).not.toHaveBeenCalled();
});

it("clears busy and progress on an attachment failure and leaves the next read usable", async () => {
	const { input, host, native, finish } = setup();
	native.mockRejectedValueOnce(new Error("failed"));
	await input.recognize(image);
	expect(host.attachments.error).toHaveBeenCalledOnce();
	expect(finish).toHaveBeenCalledOnce();
	expect(input.busyId).toBeNull();
	await input.recognize(image);
	expect(host.editor.insertText).toHaveBeenCalledExactlyOnceWith("text ");
});
