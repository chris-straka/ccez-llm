// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { type Annotation } from "./annotations";
import {
	loadDraftAnnotations,
	saveDraftAnnotations
} from "./annotation-drafts-store";
import {
	quoteFragmentText,
	snapSelectionToWordEdges,
	wordEdgeRange,
	quoteRange,
	rangesExcludingReadings
} from "./annotations-stamp";

function fragment(html: string): DocumentFragment {
	const template = document.createElement("template");
	template.innerHTML = html;
	return template.content;
}

describe("quoteFragmentText", () => {
	it("drops reading overlays and keeps the base text", () => {
		const text = quoteFragmentText(
			fragment(
				'<p>今日<span class="frb">漢<span class="frt">かん</span></span><span class="frb">字<span class="frt">じ</span></span>を読む</p>'
			)
		);
		expect(text).toBe("今日漢字を読む");
	});

	it("drops folded labels and folded-away bodies", () => {
		// Folded labels are chrome and folded bodies are hidden: a
		// drag spanning a folded block quotes neither.
		const math = quoteFragmentText(
			fragment(
				'<div class="ccez-math" data-math-index="0" data-folded="1">' +
					'<span class="ccez-math-foldedlabel">latex · 1 LOC</span>' +
					'<div class="ccez-math-body"><span class="katex">E</span></div>' +
					'<pre class="ccez-math-raw">E_n</pre></div>'
			)
		);
		expect(math).toBe("");
		const code = quoteFragmentText(
			fragment(
				'<div class="ccez-code" data-folded="1"><span class="ccez-code-foldedlabel">python · 2 LOC</span>' +
					"<pre><code>x = 1</code></pre></div>"
			)
		);
		expect(code).toBe("");
	});
});

describe("wordEdgeRange", () => {
	it("expands joined words while respecting script boundaries", () => {
		const samples: [string, number, number, string][] = [
			["le rendez-vous", 4, 6, "rendez-vous"],
			["le rendez-vous", 10, 14, "rendez-vous"],
			["pré- et post-op", 0, 2, "pré"],
			["학생들은 왔다", 2, 3, "들"],
			["テストを確認", 2, 4, "トを"],
			["مرحبا بالعالم", 2, 8, "مرحبا بالعالم"],
			["foo_bar2 baz", 2, 10, "foo_bar2 baz"]
		];
		for (const [text, start, end, expected] of samples) {
			const node = document.createTextNode(text);
			document.body.replaceChildren(node);
			const range = document.createRange();
			range.setStart(node, start);
			range.setEnd(node, end);
			expect(wordEdgeRange(range).toString(), text).toBe(expected);
		}
	});
});

describe("snapSelectionToWordEdges", () => {
	function selectIn(node: Text, start: number, end: number): Selection {
		const sel = window.getSelection();
		if (!sel) throw new Error("no selection");
		sel.setBaseAndExtent(node, start, node, end);
		return sel;
	}

	it("never stretches an Arabic word selection to the line", () => {
		// RTL drags that jump to the visual line end do it natively:
		// the word snap only ever stops at word edges, never extends.
		document.body.innerHTML = "<p>صباحات الخريف تتميز بهواء نقي</p>";
		const node = document.querySelector("p")?.firstChild;
		if (!(node instanceof Text)) throw new Error("no text");
		const text = node.textContent ?? "";
		const end = text.indexOf(" ");
		const sel = selectIn(node, 0, end);
		expect(snapSelectionToWordEdges(sel)).toBe(false);
		expect(sel.toString()).toBe("صباحات");
	});

	it("crosses badge anchors to complete a split word", () => {
		// A badge anchor wraps one mid-word character: a double-click
		// pick stops at the anchor's node edge ("automatisiert"),
		// while the word runs through it ("automatisierten").
		document.body.innerHTML =
			'<p>automatisiert<span class="ccez-ann-anchor">e<button data-ann-badge="a1">1</button></span>n words</p>';
		const first = document.querySelector("p")?.firstChild;
		if (!(first instanceof Text)) throw new Error("no text");
		const sel = selectIn(first, 0, 13);
		expect(snapSelectionToWordEdges(sel)).toBe(true);
		const range = sel.getRangeAt(0);
		expect(range.startContainer).toBe(first);
		expect(range.startOffset).toBe(0);
		const end = range.endContainer;
		if (!(end instanceof Text)) throw new Error("no end text");
		expect(end.textContent).toBe("n words");
		expect(range.endOffset).toBe(1);
	});
});

describe("draft annotation persistence", () => {
	const ann = (over: Partial<Annotation> = {}): Annotation => ({
		id: "a1" as Annotation["id"],
		messageId: "m1" as Exclude<Annotation["messageId"], undefined>,
		quote: "散歩",
		comment: "walk",
		at: 0,
		...over
	});

	beforeEach(() => {
		window.localStorage.clear();
	});

	it("restores answered drafts with their headline language and aid scope per chat", () => {
		const headline: Annotation = {
			id: "a2" as Annotation["id"],
			story: {
				link: "https://news.example/a",
				title: "La une",
				outlet: "Desk",
				lang: "fr",
				langName: "French"
			},
			quote: "une",
			comment: "",
			at: 0
		};
		const drafts = [
			ann({ quote: "كِتَاب", aidScope: "tashkeel", answer: "book" }),
			headline
		];
		saveDraftAnnotations("c1", drafts, ["c1"]);
		expect(loadDraftAnnotations("c1")).toEqual(drafts);
		expect(loadDraftAnnotations("c2")).toEqual([]);
	});

	it("keeps notes on a chat created by another tab", () => {
		localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([{ id: "foreign", messages: [] }])
		);
		saveDraftAnnotations("foreign", [ann()], ["foreign"]);
		saveDraftAnnotations("local", [], ["local"]);
		expect(loadDraftAnnotations("foreign")).toHaveLength(1);
	});

	it("clearing a chat drops its entry, orphans prune on save", () => {
		saveDraftAnnotations("c1", [ann()], ["c1", "c2"]);
		saveDraftAnnotations(
			"c2",
			[ann({ id: "a2" as Annotation["id"] })],
			["c1", "c2"]
		);
		saveDraftAnnotations("c1", [], ["c1", "c2"]);
		expect(loadDraftAnnotations("c1")).toEqual([]);
		expect(loadDraftAnnotations("c2")).toHaveLength(1);
		// Deleting a background chat keeps the active chat's drafts.
		saveDraftAnnotations("c1", [ann()], ["c1"]);
		expect(loadDraftAnnotations("c1")).toEqual([ann()]);
		expect(loadDraftAnnotations("c2")).toEqual([]);
	});

	it("drops corrupt entries and survives corrupt storage", () => {
		window.localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				c1: [
					ann(),
					null,
					"x",
					{ id: 5 },
					{ ...ann(), at: "0", aidScope: "invalid" }
				]
			})
		);
		const loaded = loadDraftAnnotations("c1");
		expect(loaded).toHaveLength(2);
		expect(loaded[1]).toEqual(ann());
		window.localStorage.setItem("ccez-llm-annotations-v1", "not json{");
		expect(loadDraftAnnotations("c1")).toEqual([]);
	});

	it("reads drafts saved under the pre-rename key", () => {
		window.localStorage.setItem(
			"ccez-studio-annotations-v1",
			JSON.stringify({ c1: [ann()] })
		);
		expect(loadDraftAnnotations("c1")).toEqual([ann()]);
	});
});

describe("quoteRange", () => {
	it("locates a quote split by a stamped badge anchor", () => {
		const root = document.createElement("div");
		// A mid-quote anchor leaves the last node short while the
		// first runs long: end offsets must stay in their own node,
		// or setEnd overshoots and the range throws to null (the
		// sent-jump flash never painted).
		root.innerHTML =
			'<p>Paragraph 0. wo<span class="ccez-ann-anchor">r<button data-ann-badge="a1">1</button></span>d here.</p>';
		document.body.appendChild(root);
		const range = quoteRange(root, "word");
		expect(range?.startContainer.textContent).toBe("Paragraph 0. wo");
		expect(range?.endContainer.textContent).toBe("d here.");
		root.remove();
	});
});

describe("rangesExcludingReadings", () => {
	it("never stretches a short spaceless quote across its line", () => {
		const root = document.createElement("div");
		root.innerHTML =
			'<p>に本を<span class="frb">読<span class="frt">よ</span></span>む午後の時間は</p>';
		document.body.appendChild(root);
		// The full locate-then-split pipeline, as the wash walker runs it.
		const located = quoteRange(root, "読む午")!;
		// The raw range spans the reading between its base endpoints:
		// this is the text the registry used to paint yellow.
		expect(located.toString()).toBe("読よむ午");
		const parts = rangesExcludingReadings(located);
		expect(parts.map((r) => r.toString()).join("")).toBe("読む午");
		root.remove();
	});
});
