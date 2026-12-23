import { describe, it, expect } from "vitest";
import {
	FILE_MARKER,
	IMAGE_MARKER,
	IMAGE_MAX_DIM,
	MAX_FILE_CHARS,
	findPasteSlots,
	PASTE_CLOSE,
	PASTE_OPEN,
	dropFileAttachmentsAtIndexes,
	dropPastedAttachmentsAtIndexes,
	extractAttachmentTags,
	fitDimensions,
	isPastedTextAttachment,
	isTextFile,
	makePastedTextAttachment,
	pastedTextMarker,
	reconcileTagRemovals,
	writePastedTextAt,
	splicePastedText,
	splicePastedFolds,
	spliceSendText,
	stripAttachmentMarkers,
	type Attachment
} from "./attachments";
import { estimateTextTokens } from "./render";

describe("downscale dimensions", () => {
	it("caps the long side at IMAGE_MAX_DIM, keeping aspect ratio", () => {
		const { width, height } = fitDimensions(4000, 2000);
		expect(Math.max(width, height)).toBe(IMAGE_MAX_DIM);
		expect(width / height).toBeCloseTo(2, 1);
	});
});

describe("text file detection", () => {
	const file = (name: string, type: string) => ({ name, type }) as File;
	it("accepts text mimes, code extensions, and rejects binaries", () => {
		expect(isTextFile(file("a.txt", "text/plain"))).toBe(true);
		expect(isTextFile(file("app.tsx", ""))).toBe(true);
		expect(isTextFile(file("data.json", "application/json"))).toBe(true);
		expect(isTextFile(file("photo.png", "image/png"))).toBe(false);
		expect(isTextFile(file("app.zip", "application/zip"))).toBe(false);
	});
});

describe("attachment markers", () => {
	it("strips both tag kinds on send, keeping prose and blank lines", () => {
		const text = `hello\n${IMAGE_MARKER}\nworld`;
		expect(stripAttachmentMarkers(text)).toBe("hello\nworld");
		expect(stripAttachmentMarkers("no markers")).toBe("no markers");
		// Tags typed beside prose strip; the user's words and blank
		// lines survive.
		expect(stripAttachmentMarkers(`${IMAGE_MARKER} describe this`)).toBe(
			"describe this"
		);
		expect(stripAttachmentMarkers(`look ${IMAGE_MARKER} here`)).toBe(
			"look here"
		);
		expect(stripAttachmentMarkers(`hello\n\n${IMAGE_MARKER} \nworld`)).toBe(
			"hello\n\nworld"
		);
		// Stacked tags on one line all go, mixed kinds alike.
		expect(stripAttachmentMarkers(`${IMAGE_MARKER} ${IMAGE_MARKER} `)).toBe("");
		expect(stripAttachmentMarkers(`${FILE_MARKER} read this`)).toBe(
			"read this"
		);
		expect(stripAttachmentMarkers(`see ${FILE_MARKER} now`)).toBe("see now");
		expect(stripAttachmentMarkers(`${IMAGE_MARKER} ${FILE_MARKER} `)).toBe("");
	});
});

function testAttachment(
	partial: Partial<Attachment> & { kind: Attachment["kind"] }
): Attachment {
	return {
		id: partial.id ?? Math.random().toString(36),
		name: "file",
		mime: "text/plain",
		dataUrl: null,
		text: null,
		width: null,
		height: null,
		tokens: 1,
		...partial
	};
}

describe("extractAttachmentTags", () => {
	it("leaves fenced blocks and code spans alone", () => {
		const doc = [
			"```",
			`${IMAGE_MARKER} in a fence`,
			"```",
			`talk about \`${FILE_MARKER}\` inline`
		].join("\n");
		const { stripped, tags } = extractAttachmentTags(doc);
		expect(tags).toEqual([]);
		expect(stripped).toBe(doc);
	});
});

describe("makePastedTextAttachment", () => {
	it("caps like file drops and leaves files unflagged", () => {
		const att = makePastedTextAttachment("a".repeat(MAX_FILE_CHARS + 10));
		expect(att.text?.length).toBe(MAX_FILE_CHARS);
		expect(pastedTextMarker(att.text?.length ?? 0)).toBe(
			`[Pasted ${MAX_FILE_CHARS} chars]`
		);
		expect(isPastedTextAttachment(testAttachment({ kind: "text" }))).toBe(
			false
		);
		expect(isPastedTextAttachment(testAttachment({ kind: "image" }))).toBe(
			false
		);
	});
});

describe("splicePastedText", () => {
	it("splices stored text at tag positions index-matched", () => {
		const doc = `intro ${pastedTextMarker(3)} middle ${pastedTextMarker(3)} end`;
		expect(splicePastedText(doc, ["AAA", "BBB"])).toBe(
			"intro AAA middle BBB end"
		);
	});

	it("leaves tags without text literal and end-appends texts without tags", () => {
		// Fewer texts than tags: the orphan tag stays (hand-typed or
		// resurrected by undo), exactly like an unmatched literal.
		expect(splicePastedText(`a ${pastedTextMarker(3)}`, [])).toBe(
			`a ${pastedTextMarker(3)}`
		);
		// More texts than tags: leftovers end-append like files.
		expect(splicePastedText("hi", ["AAA", "BBB"])).toBe("hi\n\nAAA\n\nBBB");
		expect(splicePastedText("", ["AAA"])).toBe("AAA");
		expect(splicePastedText("hi", [])).toBe("hi");
	});
});

describe("splicePastedFolds", () => {
	it("keeps a bracketed paste region whole under one fold", () => {
		// News launches bracket the article as a paste region: the
		// brackets ride into storage and the fold spans them.
		const prose = `${PASTE_OPEN}BBB${PASTE_CLOSE}`;
		const doc = `intro ${pastedTextMarker(prose.length)} end`;
		const { text, folds } = splicePastedFolds(doc, [prose]);
		expect(text).toBe(`intro ${prose} end`);
		expect(folds).toEqual([
			{ start: 6, end: 6 + prose.length, chars: prose.length }
		]);
	});
});

describe("paste slots", () => {
	const tag = pastedTextMarker(3);
	const region = (inner: string): string =>
		`${PASTE_OPEN}${inner}${PASTE_CLOSE}`;

	it("ignores tags inside regions and unbalanced markers", () => {
		// A tag inside pasted prose is literal content, never a slot.
		expect(findPasteSlots(region(`x ${tag} y`))).toHaveLength(1);
		// Unbalanced markers scan as plain text.
		expect(findPasteSlots(`a ${PASTE_OPEN}b`)).toHaveLength(0);
		expect(findPasteSlots(`a b${PASTE_CLOSE}`)).toHaveLength(0);
		// Nested openers still end at the first close.
		const nested = `${PASTE_OPEN}a ${PASTE_OPEN}b${PASTE_CLOSE} c${PASTE_CLOSE}`;
		const slots = findPasteSlots(nested);
		expect(slots).toHaveLength(1);
		expect(slots[0]!.inner).toBe(`a ${PASTE_OPEN}b`);
	});
});

describe("pasted-aware index drops", () => {
	const pasted = (id: string) => ({
		...testAttachment({ id, kind: "text" }),
		pastedText: true
	});
	const file = (id: string) => testAttachment({ id, kind: "text" });

	it("pairs file tags with file drops and pasted tags with pasted drops", () => {
		const list = [file("f"), pasted("p"), file("g")];
		expect(dropFileAttachmentsAtIndexes(list, [0]).map((a) => a.id)).toEqual([
			"p",
			"g"
		]);
		expect(dropFileAttachmentsAtIndexes(list, [1]).map((a) => a.id)).toEqual([
			"f",
			"p"
		]);
		expect(dropPastedAttachmentsAtIndexes(list, [0]).map((a) => a.id)).toEqual([
			"f",
			"g"
		]);
		expect(dropPastedAttachmentsAtIndexes(list, [4]).map((a) => a.id)).toEqual([
			"f",
			"p",
			"g"
		]);
	});
});

describe("writePastedTextAt", () => {
	const pasted = (id: string, text: string | null) => ({
		...testAttachment({ id, kind: "text", text }),
		pastedText: true
	});
	it("rewrites the Nth pasted prose and retokens, files untouched", () => {
		const file = testAttachment({ id: "f", kind: "text", text: "file prose" });
		const before = estimateTextTokens("first paste");
		const list = [file, pasted("p0", "first paste"), pasted("p1", "second")];
		const next = writePastedTextAt(list, 0, "edited prose here");
		expect(next[1]?.text).toBe("edited prose here");
		expect(next[1]?.tokens).toBe(estimateTextTokens("edited prose here"));
		expect(next[1]?.tokens).not.toBe(before);
		expect(next[0]?.text).toBe("file prose");
		expect(next[2]?.text).toBe("second");
		// The input list is untouched (Svelte reactivity needs a new array).
		expect(list[1]?.text).toBe("first paste");
	});
});

describe("reconcileTagRemovals", () => {
	const img = (id: string) => testAttachment({ id, kind: "image" });
	const file = (id: string) => testAttachment({ id, kind: "text" });
	const ids = (list: Attachment[]) => list.map((a) => a.id);
	it("drops explicitly removed tags by index", () => {
		const list = [img("a"), img("b")];
		expect(
			ids(
				reconcileTagRemovals(list, 1, 0, 2, 0, { image: [0], file: [] }, 0, 0)
			)
		).toEqual(["b"]);
	});
	it("drops orphan attachments newest-first", () => {
		const list = [img("a"), img("b"), file("c")];
		expect(
			ids(reconcileTagRemovals(list, 1, 1, 1, 1, undefined, 0, 0))
		).toEqual(["a", "c"]);
	});
});

describe("spliceSendText", () => {
	const pasted = (id: string, text: string) => ({
		...testAttachment({ id, kind: "text" as const, text }),
		pastedText: true as const
	});

	it("splices pasted pills inline and keeps the rest", () => {
		const img = testAttachment({ id: "i", kind: "image" });
		const { stored, kept, pastedFolds } = spliceSendText(
			`hi ${pastedTextMarker(3)}`,
			[pasted("p", "AAA "), img]
		);
		expect(stored).toBe(`hi AAA ${IMAGE_MARKER}`);
		expect(kept.map((a) => a.id)).toEqual(["i"]);
		expect(pastedFolds).toEqual([{ start: 3, end: 6, chars: 3 }]);
	});
});
