// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	FILE_MARKER,
	IMAGE_MARKER,
	countMarkers,
	type Attachment
} from "./attachments";
import { createEditorAttachments } from "./editor-attachments.svelte";
import { createTextareaEditor, type PromptEditor } from "./textarea-editor";

function attachment(
	name: string,
	kind: Attachment["kind"] = "image"
): Attachment {
	return {
		id: name,
		name,
		mime: kind === "image" ? "image/png" : "text/plain",
		kind,
		dataUrl: null,
		text: kind === "text" ? name : null,
		width: null,
		height: null,
		tokens: 1
	};
}

function setup(
	convert = async (file: File) =>
		attachment(file.name, file.name.endsWith(".txt") ? "text" : "image")
) {
	const node = document.createElement("div");
	document.body.appendChild(node);
	const feedback = { clearError: vi.fn(), error: vi.fn() };
	const files = createEditorAttachments(() => editor, feedback, convert);
	const editor: PromptEditor = createTextareaEditor(node, {
		onSubmit: vi.fn(),
		onHopOut: vi.fn(),
		...files.handlers
	});
	return { editor, files, feedback };
}

afterEach(() => document.body.replaceChildren());

describe("editor attachments", () => {
	it("keeps files, images and pasted text indexed independently on removal", async () => {
		const { editor, files } = setup();
		files.addText("a long passage");
		await files.addFiles(
			["one.png", "notes.txt", "two.png", "more.txt"].map(
				(name) => new File([], name)
			)
		);
		files.remove("notes.txt");
		files.remove("two.png");
		expect(files.list.map((a) => a.name).slice(1)).toEqual([
			"one.png",
			"more.txt"
		]);
		expect(files.handlers.onCopyPastedTexts([0])).toEqual(["a long passage"]);
		expect(countMarkers(editor.getText(), FILE_MARKER)).toBe(1);
		expect(countMarkers(editor.getText(), IMAGE_MARKER)).toBe(1);
		files.handlers.onPasteSlotCollapsed(0, "revised");
		expect(files.handlers.onCopyPastedTexts([0])).toEqual(["revised"]);
		editor.destroy();
	});

	it("deleting the middle tag drops only its own file and clears its error", () => {
		const { editor, files, feedback } = setup();
		files.reset(["a", "b", "c"].map((name) => attachment(name)));
		files.setText([IMAGE_MARKER, IMAGE_MARKER, IMAGE_MARKER].join(" "));
		files.handlers.onDocChange([IMAGE_MARKER, IMAGE_MARKER].join(" "), {
			image: [1],
			file: []
		});
		expect(files.list.map((a) => a.name)).toEqual(["a", "c"]);
		expect(feedback.clearError).toHaveBeenCalledOnce();
		editor.destroy();
	});

	it("clearing a draft removes the tags but keeps the prose", () => {
		const { editor, files } = setup();
		files.reset([attachment("plot")]);
		files.setText("hello " + IMAGE_MARKER);
		files.clear();
		expect(files.list).toEqual([]);
		expect(editor.getText().trim()).toBe("hello");
		editor.destroy();
	});

	it.each(["finished", "rejected"])(
		"ignores a late file read after replacing the draft (%s)",
		async (outcome) => {
			const read = Promise.withResolvers<Attachment>();
			const { editor, files, feedback } = setup(() => read.promise);
			const pending = files.addFiles([new File([], "old.png")]);
			expect(files.busy).toBe(1);
			files.reset([attachment("new.png")]);
			files.setText("new " + IMAGE_MARKER);
			if (outcome === "finished") read.resolve(attachment("old.png"));
			else read.reject(new Error("unreadable"));
			await pending;
			expect(files.busy).toBe(0);
			expect(files.list.map((a) => a.id)).toEqual(["new.png"]);
			expect(editor.getText()).toBe("new " + IMAGE_MARKER);
			expect(feedback.error).not.toHaveBeenCalled();
			editor.destroy();
		}
	);

	it("keeps a successful file when the previous one failed", async () => {
		const { editor, files, feedback } = setup(async (file) => {
			if (file.name === "bad") throw new Error("unreadable");
			return attachment(file.name);
		});
		await files.addFiles([new File([], "bad"), new File([], "good")]);
		expect(feedback.error).toHaveBeenCalledWith("unreadable");
		expect(files.list.map((a) => a.id)).toEqual(["good"]);
		expect(countMarkers(editor.getText())).toBe(1);
		editor.destroy();
	});
});
