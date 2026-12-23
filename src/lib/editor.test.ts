import { describe, it, expect } from "vitest";
import {
	sendPasteFolds,
	bakeEditedMessage,
	pastedCutAt,
	pastedCopyIndexes,
	expandPastedTags,
	removedMarkerIndexes,
	dataUrlsToImageFiles,
	expandDeletionUnits
} from "./editor";
import {
	removePastedAt,
	countPasteSlots,
	pastedTextMarker,
	PASTE_CLOSE,
	PASTE_OPEN,
	IMAGE_MARKER
} from "./attachments";

describe("sendPasteFolds", () => {
	it("shifts spans past marker lines and trim", () => {
		const doc = `\n\n${IMAGE_MARKER}\nhello PASTED`;
		const { text, folds } = sendPasteFolds(doc, [
			{ from: 23, to: 29, chars: 6 }
		]);
		expect(text).toBe("hello PASTED");
		expect(folds).toEqual([{ start: 6, end: 12, chars: 6 }]);
	});

	it("drops spans touched by stripping instead of misplacing them", () => {
		const doc = `aaa\n${IMAGE_MARKER}\nbbb`;
		expect(sendPasteFolds(doc, [{ from: 2, to: 24, chars: 22 }]).folds).toEqual(
			[]
		);
	});
});

describe("pastedCopyIndexes", () => {
	it("addresses expanded regions in slot order with tags", () => {
		const region = `${PASTE_OPEN}xy${PASTE_CLOSE}`;
		const doc = `${pastedTextMarker(3)} one\n${region} two`;
		const secondStart = doc.indexOf(region);
		expect(pastedCopyIndexes(doc, secondStart, doc.length)).toEqual([1]);
		expect(pastedCopyIndexes(doc, 0, doc.length)).toEqual([0, 1]);
	});
});

describe("expandPastedTags", () => {
	it("keeps tags literal without a stored text (hand-typed, dropped pill)", () => {
		const selected = `see ${pastedTextMarker(3)} end`;
		expect(expandPastedTags(selected, [])).toBe(selected);
		expect(expandPastedTags(selected, [null])).toBe(selected);
		const two = `${pastedTextMarker(3)} ${pastedTextMarker(3)}`;
		expect(expandPastedTags(two, ["AAA"])).toBe(`AAA ${pastedTextMarker(3)}`);
	});
});

describe("removedMarkerIndexes", () => {
	const two = `${IMAGE_MARKER} one\n${IMAGE_MARKER} two`;

	it("reports deleted occurrences per kind in document order", () => {
		// Deleting the first tag's span reports image index 0 …
		const firstEnd = two.indexOf("\n");
		expect(removedMarkerIndexes(two, [{ from: 0, to: firstEnd }])).toEqual({
			image: [0],
			file: []
		});
		// … and the second reports index 1 (the desync fix: the host
		// drops the matching attachment, not the newest).
		const secondStart = firstEnd + 1;
		expect(
			removedMarkerIndexes(two, [{ from: secondStart, to: two.length }])
		).toEqual({
			image: [1],
			file: []
		});
	});
});

describe("dataUrlsToImageFiles", () => {
	const PNG =
		"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

	it("rehydrates data URLs into paste-ready files in order", async () => {
		const files = await dataUrlsToImageFiles([PNG, PNG]);
		expect(files.map((f) => f.name)).toEqual([
			"pasted-image-0.png",
			"pasted-image-1.png"
		]);
		expect(files[0]?.type).toBe("image/png");
		expect(files[0]?.size).toBeGreaterThan(0);
	});
});

describe("expandDeletionUnits", () => {
	const tag = IMAGE_MARKER;

	it("takes the whole region on bracket touches, interior edits pass", () => {
		// "a ⟦wxyz⟧ b": region [2, 8), brackets at 2 and 7.
		const doc = `a ${PASTE_OPEN}wxyz${PASTE_CLOSE} b`;
		// Backspace over either bracket takes the region.
		expect(expandDeletionUnits(doc, [], [{ from: 2, to: 3 }])).toEqual([
			{ from: 2, to: 8 }
		]);
		expect(expandDeletionUnits(doc, [], [{ from: 7, to: 8 }])).toEqual([
			{ from: 2, to: 8 }
		]);
		// Interior word edits pass through untouched.
		expect(expandDeletionUnits(doc, [], [{ from: 4, to: 5 }])).toEqual([
			{ from: 4, to: 5 }
		]);
	});

	it("spares neighbors the tag merely borders", () => {
		const doc = `${tag} x`;
		expect(expandDeletionUnits(doc, [], [{ from: 14, to: 15 }])).toEqual([
			{ from: 14, to: 15 }
		]);
		expect(expandDeletionUnits(doc, [], [{ from: 15, to: 16 }])).toEqual([
			{ from: 15, to: 16 }
		]);
	});
});

describe("pastedCutAt", () => {
	const region = (inner: string): string =>
		`${PASTE_OPEN}${inner}${PASTE_CLOSE}`;
	const battery = [
		"plain text",
		`look ${pastedTextMarker(12)} here`,
		`${pastedTextMarker(7)} `,
		`before\n${pastedTextMarker(200)} \nafter`,
		`a ${pastedTextMarker(9)} b ${pastedTextMarker(44)}`,
		`${IMAGE_MARKER} ${pastedTextMarker(5)}`,
		`look ${region("xy")} here`,
		`a ${region("x\ny")} b`,
		`before\n${region("xy")}\nafter`,
		`${pastedTextMarker(9)} ${region("xy")}`
	];

	it("matches removePastedAt on every battery doc and index", () => {
		for (const doc of battery) {
			const count = countPasteSlots(doc);
			for (let index = 0; index < count + 1; index++) {
				const cut = pastedCutAt(doc, index);
				if (index >= count) {
					expect(cut).toBeNull();
					continue;
				}
				expect(cut).not.toBeNull();
				const applied =
					doc.slice(0, cut?.from) + (cut?.insert ?? "") + doc.slice(cut?.to);
				expect(applied).toBe(removePastedAt(doc, index));
			}
		}
		expect(pastedCutAt(pastedTextMarker(5), -1)).toBeNull();
	});
});

describe("bakeEditedMessage", () => {
	it("keeps stored folds on an untouched save", () => {
		const prev = [{ start: 0, end: 5, chars: 10 }];
		const { stored, folds } = bakeEditedMessage("hello", [], 0, "hello", prev);
		expect(stored).toBe("hello");
		expect(folds).toBe(prev);
	});
});
