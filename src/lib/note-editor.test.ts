// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tick } from "svelte";
import { newAnnotationId } from "./annotations";
import { createNoteEditor } from "./note-editor.svelte";

function setup(phone = false) {
	const host = {
		phone,
		thread: document.createElement("div"),
		settings: { fontScale: 1, chatWidth: 36 },
		anchor: vi.fn(),
		commit: vi.fn(),
		discard: vi.fn(),
		focusComposer: vi.fn(),
		opened: vi.fn(),
		hidden: vi.fn()
	};
	const editor = createNoteEditor(host);
	const id = newAnnotationId();
	const field = document.createElement("textarea");
	document.body.append(field);
	editor.box = field;
	return { editor, host, id, field };
}
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.replaceChildren();
});

it("keeps IME and newline keys in the field, then files once and protects the composer from the same Enter", () => {
	const { editor, host, id } = setup();
	editor.create(id, 20, 80, "");
	const press = (extra: KeyboardEventInit = {}) => {
		const key = new KeyboardEvent("keydown", {
			key: "Enter",
			cancelable: true,
			...extra
		});
		editor.key(key);
		return key.defaultPrevented;
	};
	expect(press({ isComposing: true })).toBe(false);
	expect(press({ shiftKey: true })).toBe(false);
	expect(host.commit).not.toHaveBeenCalled();
	expect(press()).toBe(true);
	editor.blur();
	expect(host.commit).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ id, fresh: true }),
		""
	);
	expect(editor.guardingSend).toBe(true);
	editor.beginGesture();
	expect(editor.guardingSend).toBe(false);
	vi.advanceTimersByTime(160);
	expect(editor.open).toBeNull();
	expect(host.hidden).toHaveBeenCalledOnce();
});

it("protects a replacement note from the previous fade, focus and badge cancellation", async () => {
	const { editor, host, id, field } = setup();
	const focus = vi.spyOn(field, "focus");
	editor.create(id, 0, 0, "   ");
	editor.finish();
	expect(host.discard).toHaveBeenCalledOnce();
	const next = newAnnotationId();
	editor.edit(next, "filed");
	expect(editor.cancelFor(id)).toBe(false);
	editor.close(id);
	await tick();
	vi.advanceTimersByTime(600);
	expect(focus).toHaveBeenCalledOnce();
	expect(host.hidden).not.toHaveBeenCalled();
	expect(editor.open?.id).toBe(next);
	editor.draft = "corrected";
	editor.finish();
	expect(host.commit).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ id: next, fresh: false }),
		"corrected"
	);
	expect(editor.guardingSend).toBe(false);
	editor.close();
	vi.advanceTimersByTime(200);
	expect(host.hidden).not.toHaveBeenCalled();
});

it("tracks the quote through scrolling and rebases after resizing", () => {
	const { editor, host, id } = setup();
	const note = {
		anchor: { left: 2, right: 10, top: 100, bottom: 130 },
		clearTop: 80,
		column: { left: 0, right: 100 }
	};
	host.thread.scrollTop = 60;
	editor.create(id, 20, 140, "test", note);
	host.thread.scrollTop += 30;
	editor.trackScroll();
	expect(editor.open).toMatchObject({
		y: 110,
		note: { anchor: { top: 70, bottom: 100 }, clearTop: 50 }
	});
	host.anchor.mockReturnValue(note);
	editor.reanchorNote();
	expect(host.anchor).toHaveBeenCalledWith(
		id,
		expect.objectContaining({ top: 70 })
	);
	host.thread.scrollTop -= 10;
	editor.trackScroll();
	expect(editor.open?.note?.anchor.top).toBe(110);
	expect(note.anchor.top).toBe(100);
	editor.close();
});

it("keeps a phone draft through keyboard dismissal and scrolling, then saves on an outside tap", async () => {
	const { editor, host, id, field } = setup(true);
	const stop = editor.watchTouches();
	const touch = (type: string, y: number) => {
		const event = new Event(type, { bubbles: true });
		Object.defineProperty(event, "changedTouches", {
			value: [{ clientX: 10, clientY: y }]
		});
		document.body.dispatchEvent(event);
	};
	try {
		editor.edit(id, "retained");
		await tick();
		field.blur();
		editor.blur();
		touch("touchstart", 20);
		touch("touchmove", 80);
		touch("touchend", 80);
		editor.blur();
		expect(host.commit).not.toHaveBeenCalled();
		expect(editor.draft).toBe("retained");
		touch("touchstart", 20);
		touch("touchend", 20);
		expect(host.commit).toHaveBeenCalledOnce();
	} finally {
		stop();
		editor.close();
	}
});
