import { describe, it, expect } from "vitest";
import {
	addAnnotation,
	duplicateAnnotationId,
	seedAnnotationsFromRefs,
	annotationsAfterEdit
} from "./annotations";
// The block fns are bake setup for the pinning/seeding tests below.
import { splitAnnotationBlock, withAnnotations } from "./annotation-block";
import type { ChatMsgId } from "./chat";
import type { Annotation, AnnotationId } from "./annotations";

describe("duplicateAnnotationId", () => {
	it("treats aid scope as part of span identity", () => {
		const msg = "m1" as ChatMsgId;
		const scoped: Annotation[] = [
			{
				id: "a1" as AnnotationId,
				messageId: msg,
				quote: "Kyoto",
				comment: "",
				aidScope: "tashkeel"
			}
		];
		// Same span in the bare text is not a twin of the vocalized one.
		expect(
			duplicateAnnotationId(scoped, { messageId: msg }, "Kyoto", 0)
		).toBeNull();
		expect(
			duplicateAnnotationId(scoped, { messageId: msg }, "Kyoto", 0, "tashkeel")
		).toBe("a1");
		// Unscoped lists match unscoped lookups, as before.
		const plain = addAnnotation([], msg, "Kyoto");
		expect(duplicateAnnotationId(plain, { messageId: msg }, "Kyoto", 0)).toBe(
			plain[0]?.id ?? null
		);
		expect(
			duplicateAnnotationId(plain, { messageId: msg }, "Kyoto", 0, "tashkeel")
		).toBeNull();
	});
});

describe("story-anchored annotations", () => {
	const story = { link: "https://x/y", title: "T", outlet: "O", lang: "fr" };
	const storyNote = (id: string, quote: string): Annotation => ({
		id: id as AnnotationId,
		story,
		quote,
		comment: ""
	});
	it("finds dupes per story link, apart from messages", () => {
		const list: Annotation[] = [
			storyNote("s1", "q"),
			storyNote("s2", "qq"),
			{
				id: "m1a" as AnnotationId,
				messageId: "m1" as ChatMsgId,
				quote: "q",
				comment: ""
			}
		];
		expect(duplicateAnnotationId(list, { story }, "q")).toBe("s1");
		expect(duplicateAnnotationId(list, { story }, "missing")).toBeNull();
	});
});

describe("seedAnnotationsFromRefs", () => {
	it("rebakes an untouched block byte-for-byte (answers kept)", () => {
		const content = withAnnotations("hallo", [
			{ quote: "Bahnhof", comment: "", answer: "train station" },
			{ quote: "Nähe", comment: "near?" }
		]);
		const split = splitAnnotationBlock(content)!;
		const seeds = seedAnnotationsFromRefs("m1" as ChatMsgId, split.refs);
		expect(seeds[0]?.comment).toBe("");
		expect(withAnnotations(split.text, seeds)).toBe(content);
	});
});

describe("annotationsAfterEdit", () => {
	const ann = (id: string): Annotation => ({
		id: id as AnnotationId,
		messageId: "m" as ChatMsgId,
		quote: id,
		comment: ""
	});

	it("keeps notes filed mid-edit", () => {
		const live = [ann("seed"), ann("new"), ann("later")];
		const ids = (list: Annotation[]) => list.map((a) => a.id);
		expect(ids(annotationsAfterEdit([], live, new Set(["seed"])))).toEqual([
			"new",
			"later"
		]);
		expect(ids(annotationsAfterEdit(null, live, new Set(["seed"])))).toEqual([
			"new",
			"later"
		]);
	});
});
