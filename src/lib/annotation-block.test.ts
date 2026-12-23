import { describe, it, expect } from "vitest";
import { addAnnotation } from "./annotations";
import {
	withAnnotations,
	rewriteAnnotationComment,
	splitAnnotationBlock,
	planClearSentRefs
} from "./annotation-block";
import type { ChatMsgId } from "./chat";
import type { AnnotationId } from "./annotations";

describe("rewriteAnnotationComment", () => {
	const baked =
		'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?\n2. "merci" — ?';

	it("swaps one ref's comment and keeps the rest", () => {
		expect(rewriteAnnotationComment(baked, 2, "thanks")).toBe(
			'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?\n2. "merci" — thanks'
		);
	});

	it("collapses a multi-line comment so the block still parses", () => {
		const out = withAnnotations("", [
			{ quote: "bonjour", comment: "line one\nline two", answer: "hi" },
			{ quote: "merci", comment: "", answer: "thanks" }
		]);
		expect(splitAnnotationBlock(out)?.refs).toEqual([
			{ n: 1, quote: "bonjour", comment: "line one line two", answer: "hi" },
			{ n: 2, quote: "merci", comment: "?", answer: "thanks" }
		]);
	});
});
describe("planClearSentRefs", () => {
	it("reports gone blocks, deletes refs-only, rewrites the rest", () => {
		const list = addAnnotation([], "m1" as ChatMsgId, "langue", "meaning?");
		expect(planClearSentRefs("user", "just a prompt")).toEqual({
			kind: "gone"
		});
		expect(planClearSentRefs("user", withAnnotations("", list))).toEqual({
			kind: "delete"
		});
		expect(planClearSentRefs("user", withAnnotations("explain", list))).toEqual(
			{
				kind: "rewrote",
				bare: "explain"
			}
		);
	});
});
describe("annotation block", () => {
	it("round-trips baked blocks back into text plus refs", () => {
		const list = addAnnotation([], "m1" as ChatMsgId, "langue", "meaning?");
		const withTwo: typeof list = [
			...list,
			{
				id: "a2" as AnnotationId,
				messageId: "m1" as ChatMsgId,
				quote: "alphabet",
				comment: ""
			}
		];
		const split = splitAnnotationBlock(withAnnotations("explain", withTwo));
		expect(split?.text).toBe("explain");
		expect(split?.refs).toEqual([
			{ n: 1, quote: "langue", comment: "meaning?" },
			{ n: 2, quote: "alphabet", comment: "?" }
		]);
	});

	it("leaves normal messages and lookalikes untouched", () => {
		expect(splitAnnotationBlock("just a prompt")).toBeNull();
		expect(
			splitAnnotationBlock("explain\n\nAnnotated selections:\n")
		).toBeNull();
		expect(
			splitAnnotationBlock("I typed\n\nAnnotated selections:\nnot a list")
		).toBeNull();
	});
});
