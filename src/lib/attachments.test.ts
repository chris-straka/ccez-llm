import { describe, it, expect } from "vitest";
import {
	ATTACH_TAG_RE,
	FILE_MARKER,
	IMAGE_MARKER,
	IMAGE_MAX_DIM,
	MAX_FILE_CHARS,
	PASTED_TAG_RE,
	countPasteSlots,
	findPasteSlots,
	PASTE_CLOSE,
	PASTE_OPEN,
	dropFileAttachmentsAtIndexes,
	dropPastedAttachmentsAtIndexes,
	extractAttachmentTags,
	fileExcerpt,
	fileMarkerInsert,
	fitDimensions,
	imageMarkerInsert,
	imageTokens,
	isPastedTextAttachment,
	isTextFile,
	leftoverAttachments,
	makePastedTextAttachment,
	pastedTextMarker,
	reconcileTagRemovals,
	syncTagRemovals,
	removeMarkerAt,
	removePastedAt,
	dropAttachmentsAtIndexes,
	attachmentImageBlobsAt,
	writePastedTextAt,
	splicePastedText,
	splicePastedFolds,
	spliceSendText,
	sentTagModelsFor,
	stripAttachmentMarkers,
	stripPastedMarkers,
	tagPlaceholder,
	blobToDataUrl,
	reconcileDropCount,
	type Attachment
} from "./attachments";
import { estimateTextTokens } from "./render";

describe("image token estimates", () => {
	it("charges a base cost plus per-tile cost", () => {
		expect(imageTokens(100, 100)).toBe(85 + 170);
		// 1024x512 → 2x1 tiles.
		expect(imageTokens(1024, 512)).toBe(85 + 170 * 2);
	});
});

describe("downscale dimensions", () => {
	it("leaves small images alone", () => {
		expect(fitDimensions(800, 600)).toEqual({ width: 800, height: 600 });
	});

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

	it("rides the paste's line one space apart right after a collapsed paste", () => {
		// Same line, single-space separation, caret after the space.
		expect(imageMarkerInsert("pasted words", true)).toBe(` ${IMAGE_MARKER} `);
		expect(fileMarkerInsert("pasted words", true)).toBe(` ${FILE_MARKER} `);
		// Already spaced: no doubling.
		expect(imageMarkerInsert("pasted words ", true)).toBe(`${IMAGE_MARKER} `);
		// Elsewhere the usual prefix applies even with the flag set.
		expect(imageMarkerInsert("", true)).toBe(`${IMAGE_MARKER} `);
		expect(imageMarkerInsert("draft\n", true)).toBe(`${IMAGE_MARKER} `);
		// Without the flag spaceless prose still takes the tag on
		// its line, one space apart — never a line of its own.
		expect(imageMarkerInsert("pasted words", false)).toBe(` ${IMAGE_MARKER} `);
	});

	it("removes one marker tag at a time, sparing beside-prose", () => {
		const text = `hello\n${IMAGE_MARKER}\n${IMAGE_MARKER}\nworld`;
		expect(removeMarkerAt(text, IMAGE_MARKER, 0)).toBe(
			`hello\n${IMAGE_MARKER}\nworld`
		);
		expect(removeMarkerAt("no markers", IMAGE_MARKER, 0)).toBe("no markers");
		// Pill → tag on a lived-in line: the tag goes, the words stay.
		expect(
			removeMarkerAt(`${IMAGE_MARKER} describe this`, IMAGE_MARKER, 0)
		).toBe("describe this");
		expect(removeMarkerAt(`look ${IMAGE_MARKER} here`, IMAGE_MARKER, 0)).toBe(
			"look here"
		);
		expect(removeMarkerAt(`${IMAGE_MARKER} `, IMAGE_MARKER, 0)).toBe("");
		// File tags remove by kind, never touching image tags.
		expect(removeMarkerAt(`${FILE_MARKER} read this`, FILE_MARKER, 0)).toBe(
			"read this"
		);
		expect(
			removeMarkerAt(`${IMAGE_MARKER} ${FILE_MARKER}`, FILE_MARKER, 0)
		).toBe(`${IMAGE_MARKER}`);
		expect(removeMarkerAt(`${IMAGE_MARKER} x`, FILE_MARKER, 0)).toBe(
			`${IMAGE_MARKER} x`
		);
	});

	it("removes the index-th tag, so a pill drops its own", () => {
		const two = `${IMAGE_MARKER} one\n${IMAGE_MARKER} two`;
		// Deleting one tag keeps the other's line (beside-prose
		// survives on the edited line, as in the legacy path).
		expect(removeMarkerAt(two, IMAGE_MARKER, 0)).toBe(
			`one\n${IMAGE_MARKER} two`
		);
		expect(removeMarkerAt(two, IMAGE_MARKER, 1)).toBe(
			`${IMAGE_MARKER} one\ntwo`
		);
		// Stacked on one line index by occurrence, not by line.
		const stacked = `${IMAGE_MARKER} ${IMAGE_MARKER} end`;
		expect(removeMarkerAt(stacked, IMAGE_MARKER, 1)).toBe(
			`${IMAGE_MARKER} end`
		);
		// Kinds index separately; out-of-range leaves text untouched.
		const mixed = `${IMAGE_MARKER} ${FILE_MARKER} ${IMAGE_MARKER}`;
		expect(removeMarkerAt(mixed, FILE_MARKER, 0)).toBe(
			`${IMAGE_MARKER} ${IMAGE_MARKER}`
		);
		expect(removeMarkerAt(two, IMAGE_MARKER, 2)).toBe(two);
		expect(removeMarkerAt(two, IMAGE_MARKER, -1)).toBe(two);
		expect(removeMarkerAt("no markers", IMAGE_MARKER, 0)).toBe("no markers");
	});

	it("excerpts leading file text with an ellipsis past the cap", () => {
		expect(fileExcerpt("short")).toBe("short");
		expect(fileExcerpt("a".repeat(240))).toBe("a".repeat(240));
		expect(fileExcerpt(`a${"b".repeat(300)}`)).toBe(`a${"b".repeat(239)}…`);
		expect(fileExcerpt("line one\nline two")).toBe("line one\nline two");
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
	it("replaces literals with kind-indexed placeholders in order", () => {
		const doc = `${IMAGE_MARKER} what do you see here?\n${FILE_MARKER} notes`;
		const { stripped, tags } = extractAttachmentTags(doc);
		expect(tags).toEqual([
			{ kind: "image", index: 0 },
			{ kind: "text", index: 0 }
		]);
		expect(stripped).toBe(
			`${tagPlaceholder("image", 0)} what do you see here?\n${tagPlaceholder("text", 0)} notes`
		);
		// Placeholders round-trip through the matcher.
		const kinds: string[] = [];
		stripped.replace(ATTACH_TAG_RE, (_m, kind: string) => {
			kinds.push(kind);
			return "";
		});
		expect(kinds).toEqual(["i", "f"]);
	});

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

describe("leftoverAttachments", () => {
	const img = (id: string) => testAttachment({ id, kind: "image" });
	const file = (id: string) => testAttachment({ id, kind: "text" });

	it("consumes the first attachments of each kind per literal", () => {
		const atts = [img("a"), img("b"), file("c")];
		expect(
			leftoverAttachments(atts, `${IMAGE_MARKER} hi`).map((a) => a.id)
		).toEqual(["b", "c"]);
		expect(leftoverAttachments(atts, "plain text").map((a) => a.id)).toEqual([
			"a",
			"b",
			"c"
		]);
		expect(
			leftoverAttachments(
				atts,
				`${IMAGE_MARKER} ${IMAGE_MARKER} ${FILE_MARKER}`
			).map((a) => a.id)
		).toEqual([]);
	});

	it("ignores literals inside code", () => {
		const atts = [img("a")];
		expect(
			leftoverAttachments(atts, `\`${IMAGE_MARKER}\``).map((a) => a.id)
		).toEqual(["a"]);
	});
});

describe("indexed attachment access", () => {
	const PNG =
		"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
	const png = (id: string, dataUrl: string | null = PNG) =>
		testAttachment({ id, kind: "image", mime: "image/png", dataUrl });
	const pngSize = async (): Promise<number> =>
		(await (await fetch(PNG)).blob()).size;

	it("reads blobs for the indexed attachments, skipping dataless ones in place", async () => {
		const atts = [
			png("a"),
			testAttachment({ id: "t", kind: "text", text: "hi" }),
			png("nodata", null),
			png("c")
		];
		// Indexes ride image order (text attachments don't shift them).
		const blobs = await attachmentImageBlobsAt(atts, [0, 1, 2]);
		expect(blobs.map((b) => b.size)).toEqual([
			await pngSize(),
			await pngSize()
		]);
		expect(await attachmentImageBlobsAt(atts, [5, -1])).toEqual([]);
	});

	it("drops one kind's attachments at document-order indexes", () => {
		const img = (id: string) => testAttachment({ id, kind: "image" });
		const file = (id: string) => testAttachment({ id, kind: "text" });
		const atts = [img("a"), file("f"), img("b"), img("c")];
		// Deleting the first tag drops the first image, files untouched.
		expect(
			dropAttachmentsAtIndexes(atts, "image", [0]).map((a) => a.id)
		).toEqual(["f", "b", "c"]);
		expect(
			dropAttachmentsAtIndexes(atts, "image", [1]).map((a) => a.id)
		).toEqual(["a", "f", "c"]);
		expect(
			dropAttachmentsAtIndexes(atts, "text", [0]).map((a) => a.id)
		).toEqual(["a", "b", "c"]);
		// Out-of-range and negative indexes drop nothing.
		expect(dropAttachmentsAtIndexes(atts, "image", [9, -1])).toHaveLength(4);
		expect(dropAttachmentsAtIndexes([], "image", [0])).toEqual([]);
	});
});

describe("reconcileDropCount", () => {
	it("drops the fall and heals orphans, never more", () => {
		// Synced fall: the difference goes.
		expect(reconcileDropCount(3, 1, 3)).toBe(2);
		// Rise or dead tags: nothing moves.
		expect(reconcileDropCount(1, 2, 1)).toBe(0);
		expect(reconcileDropCount(1, 3, 2)).toBe(0);
		// Orphan: attachments with no tags drop the excess.
		expect(reconcileDropCount(2, 0, 0)).toBe(2);
		expect(reconcileDropCount(2, 1, 1)).toBe(1);
		// Empty stays empty.
		expect(reconcileDropCount(0, 0, 0)).toBe(0);
	});
});

describe("makePastedTextAttachment", () => {
	it("builds a flagged text attachment with token cost", () => {
		const text = "pasted body";
		const att = makePastedTextAttachment(text);
		expect(att.kind).toBe("text");
		expect(att.text).toBe(text);
		expect(att.pastedText).toBe(true);
		expect(att.tokens).toBe(Math.max(1, Math.ceil(text.length / 4)));
		expect(isPastedTextAttachment(att)).toBe(true);
	});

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

describe("removePastedAt", () => {
	it("drops the indexed tag, never the first of its kind by accident", () => {
		const doc = `a ${pastedTextMarker(10)} b ${pastedTextMarker(20)}`;
		expect(removePastedAt(doc, 1)).toBe(`a ${pastedTextMarker(10)} b`);
		expect(removePastedAt(doc, 0)).toBe(`a b ${pastedTextMarker(20)}`);
	});

	it("keeps prose typed beside the tag and drops bare host lines", () => {
		expect(removePastedAt(`look ${pastedTextMarker(5)} here`, 0)).toBe(
			"look here"
		);
		expect(removePastedAt(`before\n${pastedTextMarker(5)} \nafter`, 0)).toBe(
			"before\nafter"
		);
	});
});

describe("stripPastedMarkers", () => {
	it("drops every pasted tag without touching prose spacing", () => {
		expect(stripPastedMarkers(`a  b ${pastedTextMarker(3)} c`)).toBe("a  b c");
		expect(stripPastedMarkers(`keep\n${pastedTextMarker(3)}\nkeep`)).toBe(
			"keep\nkeep"
		);
		expect(stripPastedMarkers("plain")).toBe("plain");
		// Fixed markers stay for their own strip.
		expect(stripPastedMarkers(`${IMAGE_MARKER} hi`)).toBe(`${IMAGE_MARKER} hi`);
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

	it("strips region brackets with no texts (edit-save normalization)", () => {
		// Regions dissolve to inner prose even with nothing stored;
		// tags stay literal exactly as typed.
		expect(splicePastedText(`a ${PASTE_OPEN}EDIT${PASTE_CLOSE} b`, [])).toBe(
			"a EDIT b"
		);
		expect(
			splicePastedText(
				`${pastedTextMarker(3)} ${PASTE_OPEN}x${PASTE_CLOSE}`,
				[]
			)
		).toBe(`${pastedTextMarker(3)} x`);
	});
});

describe("splicePastedFolds", () => {
	it("splices prose and folds it so the tag comes back on send", () => {
		const doc = `intro ${pastedTextMarker(3)} middle ${pastedTextMarker(3)} end`;
		const { text, folds } = splicePastedFolds(doc, ["AAA", "BBB"]);
		expect(text).toBe("intro AAA middle BBB end");
		expect(folds).toEqual([
			{ start: 6, end: 9, chars: 3 },
			{ start: 17, end: 20, chars: 3 }
		]);
		// Every fold slices exactly its prose back out.
		for (const fold of folds) {
			expect(text.slice(fold.start, fold.end)).toHaveLength(fold.chars);
		}
	});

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

	it("clamps folds into the trimmed send text", () => {
		// Trailing-space prose (the usual paste tail): the stored
		// text trims it, so the fold must end where storage ends or
		// the renderer drops it and the tag is lost.
		const { text, folds } = splicePastedFolds(`${pastedTextMarker(3)} `, [
			"AAA "
		]);
		expect(text).toBe("AAA");
		expect(folds).toEqual([{ start: 0, end: 3, chars: 3 }]);
	});
});

describe("paste slots", () => {
	const tag = pastedTextMarker(3);
	const region = (inner: string): string =>
		`${PASTE_OPEN}${inner}${PASTE_CLOSE}`;

	it("finds tags and regions in document order", () => {
		const doc = `a ${tag} b ${region("xy")} c`;
		const slots = findPasteSlots(doc);
		expect(slots.map((s) => s.kind)).toEqual(["tag", "region"]);
		expect(slots[1]).toMatchObject({ kind: "region", inner: "xy" });
		expect(doc.slice(slots[0]!.start, slots[0]!.end)).toBe(tag);
		expect(doc.slice(slots[1]!.start, slots[1]!.end)).toBe(region("xy"));
		expect(countPasteSlots(doc)).toBe(2);
	});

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

	it("removes regions whole with tag-identical line surgery", () => {
		expect(removePastedAt(`a ${region("xy")} b`, 0)).toBe("a b");
		expect(removePastedAt(`a\n${region("xy")}\nb`, 0)).toBe("a\nb");
		expect(removePastedAt(`a ${region("x\ny")} b`, 0)).toBe("a b");
		// Second slot of mixed kinds drops its own, never the first.
		expect(removePastedAt(`${tag} ${region("xy")}`, 1)).toBe(tag);
	});

	it("strips regions on reset and splices their inner prose", () => {
		expect(stripPastedMarkers(`a ${region("xy")} b`)).toBe("a b");
		// Regions splice current inner prose (edits included);
		// tags still take stored text positionally.
		expect(splicePastedText(`${tag} ${region("EDIT")}`, ["AAA"])).toBe(
			"AAA EDIT"
		);
		const { text, folds } = splicePastedFolds(`a ${region("EDIT")} b`, []);
		expect(text).toBe("a EDIT b");
		expect(folds).toEqual([{ start: 2, end: 6, chars: 4 }]);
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

	it("never mistakes fixed markers for pasted tags", () => {
		expect(`${IMAGE_MARKER} ${FILE_MARKER}`.match(PASTED_TAG_RE)).toBeNull();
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
	it("caps overlong prose like a fresh paste and ignores bad indexes", () => {
		const list = [pasted("p0", "first paste")];
		const next = writePastedTextAt(list, 0, "a".repeat(MAX_FILE_CHARS + 10));
		expect(next[0]?.text?.length).toBe(MAX_FILE_CHARS);
		expect(writePastedTextAt(list, 1, "nope")).toBe(list);
		expect(writePastedTextAt(list, -1, "nope")).toBe(list);
	});
});

describe("reconcileTagRemovals", () => {
	const img = (id: string) => testAttachment({ id, kind: "image" });
	const file = (id: string) => testAttachment({ id, kind: "text" });
	const pasted = (id: string) => ({
		...testAttachment({ id, kind: "text" }),
		pastedText: true
	});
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
	it("drops orphan pastes newest-first", () => {
		const list = [pasted("a"), pasted("b")];
		expect(
			ids(reconcileTagRemovals(list, 0, 0, 0, 0, undefined, 1, 1))
		).toEqual(["a"]);
	});
});

describe("blobToDataUrl", () => {
	it("encodes typed blobs without FileReader", async () => {
		await expect(
			blobToDataUrl(new Blob(["hi"], { type: "image/png" }))
		).resolves.toBe("data:image/png;base64,aGk=");
	});

	it("falls back to octet-stream for typeless blobs, like FileReader", async () => {
		await expect(blobToDataUrl(new Blob(["hi"]))).resolves.toBe(
			"data:application/octet-stream;base64,aGk="
		);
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

describe("sentTagModelsFor", () => {
	it("models leftovers with expanded flags", () => {
		const atts = [
			testAttachment({ id: "a", kind: "image" }),
			testAttachment({ id: "b", kind: "text", text: "hello" })
		];
		const models = sentTagModelsFor(atts, "no literals here", "m1", ["m1:b"]);
		expect(models.map((m) => [m.id, m.open])).toEqual([
			["a", false],
			["b", true]
		]);
		expect(models[1]).toMatchObject({ kind: "text", text: "hello" });
	});
});

describe("syncTagRemovals", () => {
	const img = (id: string) => testAttachment({ id, kind: "image" });
	const zero = { markers: 0, fileMarkers: 0, pasted: 0 };

	it("counts text and reports no change when tags match", () => {
		const list = [img("a")];
		const doc = `see ${IMAGE_MARKER}`;
		const step = syncTagRemovals(list, doc, undefined, zero);
		expect(step.kept.map((a) => a.id)).toEqual(["a"]);
		expect(step.cleared).toBe(false);
		expect(step.counts).toEqual({ markers: 1, fileMarkers: 0, pasted: 0 });
	});

	it("drops orphan attachments and flags the clear", () => {
		const list = [img("a"), img("b")];
		const step = syncTagRemovals(list, "no tags", undefined, {
			markers: 2,
			fileMarkers: 0,
			pasted: 0
		});
		expect(step.kept).toEqual([]);
		expect(step.cleared).toBe(true);
		expect(step.counts.markers).toBe(0);
	});
});
