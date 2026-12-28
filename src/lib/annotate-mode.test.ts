// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import {
	AnnotateMode,
	type AnnotateModeDeps,
	type SelMenuState
} from "./annotate-mode.svelte";
import {
	filePendingAnnotation,
	type Annotation,
	type AnnotationId
} from "./annotations";
import type { ChatMsg, ChatMsgId } from "./chat";

/** Window stubs for the selection-touching seams (viewport dims ride
along for the placement legs; the jsdom document stays live). */
const realWindow = (globalThis as { window?: unknown }).window;
afterEach(() => {
	if (realWindow === undefined)
		delete (globalThis as { window?: unknown }).window;
	else (globalThis as { window?: unknown }).window = realWindow;
});

function stubWindow(selection: unknown): void {
	(globalThis as { window?: unknown }).window = {
		getSelection: () => selection,
		innerWidth: 1280,
		innerHeight: 800
	};
}

/** Stub deps with call counters; DOM legs run against jsdom. */
function harness(
	opts: { phone?: boolean; quoteOffers?: boolean; messages?: ChatMsg[] } = {}
): {
	mode: AnnotateMode;
	calls: {
		asks: string[];
		panels: number;
		toasts: string[];
		errors: string[];
		buzzes: number;
		pillDrops: (string | null | undefined)[];
		review: boolean[];
		filed: { pending: Annotation | null; draft: string }[];
		speak: { quote: string; key: string; keepMenu: boolean }[];
		promptEdits: string[];
		pills: { id: string; draft: string }[];
		readings: number;
		unstuck: number;
	};
	getAnnotations: () => Annotation[];
	setAnnotations: (next: Annotation[]) => void;
	getPending: () => Annotation | null;
	setPending: (next: Annotation | null) => void;
	setDraft: (next: string) => void;
	getHighlight: () => AnnotationId | null;
	setHighlight: (id: AnnotationId | null) => void;
} {
	const calls = {
		asks: [] as string[],
		panels: 0,
		toasts: [] as string[],
		errors: [] as string[],
		buzzes: 0,
		pillDrops: [] as (string | null | undefined)[],
		review: [] as boolean[],
		filed: [] as { pending: Annotation | null; draft: string }[],
		speak: [] as { quote: string; key: string; keepMenu: boolean }[],
		promptEdits: [] as string[],
		pills: [] as { id: string; draft: string }[],
		readings: 0,
		unstuck: 0
	};
	let annotations: Annotation[] = [];
	let pending: Annotation | null = null;
	let draft = "";
	let highlight: AnnotationId | null = null;
	const deps: AnnotateModeDeps = {
		getAnnotations: () => annotations,
		setAnnotations: (next) => {
			annotations = next;
		},
		getPending: () => pending,
		setPending: (next) => {
			pending = next;
		},
		getAnnDraft: () => draft,
		setAnnDraft: (next) => {
			draft = next;
		},
		// Mirrors the drafts controller core: file + ask, null when
		// nothing is pending.
		filePendingDraft: (next, text) => {
			calls.filed.push({ pending: next, draft: text });
			const filed = filePendingAnnotation(annotations, next, text);
			if (!filed) return null;
			annotations = filed;
			const id = next?.id ?? null;
			if (id) calls.asks.push(id);
			return id;
		},
		getHighlight: () => highlight,
		setHighlight: (id) => {
			highlight = id;
		},
		setReviewOpen: (open) => {
			calls.review.push(open);
		},
		getChatMessages: () => opts.messages ?? ([] as ChatMsg[]),
		getViewMessages: () => [] as ChatMsg[],
		getMessageContent: () => null,
		isAidPinned: () => false,
		getNews: () => null,
		getSettings: () => ({
			fontScale: 1,
			inspectEnabled: false,
			hapticsEnabled: false
		}),
		isPhone: () => opts.phone ?? false,
		isIOS: () => false,
		isPreviewing: () => false,
		getScrollBox: () => undefined,
		ensureSwapObserver: () => {},
		speak: (quote, key, keepMenu) => {
			calls.speak.push({ quote, key, keepMenu });
		},
		selSpeakKey: () => "sel",
		annSpeakKey: () => "ann",
		quoteOffers: () => opts.quoteOffers ?? false,
		readingsFor: () => {
			calls.readings++;
		},
		dismissSelPanels: () => {
			calls.panels++;
		},
		openCreatePill: (id, _x, _y, text) => {
			calls.pills.push({ id, draft: text });
		},
		cancelPillFor: () => false,
		dismissPill: (id) => {
			calls.pillDrops.push(id);
		},
		stopPillMic: () => {},
		popWidth: () => 300,
		hasPromptEdit: () => false,
		commitPromptEdit: () => {},
		editInPrompt: (comment) => {
			calls.promptEdits.push(comment);
		},
		scrollRectIntoClear: () => {},
		flashJumpMark: () => {},
		unstick: () => {
			calls.unstuck++;
		},
		toast: (message) => {
			calls.toasts.push(message);
		},
		toastError: (message) => {
			calls.errors.push(message);
		},
		buzzDelete: () => {
			calls.buzzes++;
		}
	};
	return {
		mode: new AnnotateMode(deps),
		calls,
		getAnnotations: () => annotations,
		setAnnotations: (next) => {
			annotations = next;
		},
		getPending: () => pending,
		setPending: (next) => {
			pending = next;
		},
		setDraft: (next) => {
			draft = next;
		},
		getHighlight: () => highlight,
		setHighlight: (id) => {
			highlight = id;
		}
	};
}

function note(over: Partial<Annotation> = {}): Annotation {
	return {
		id: "ann-1" as AnnotationId,
		quote: "quote",
		comment: "",
		at: 0,
		...over
	};
}

function menu(over: Partial<SelMenuState> = {}): SelMenuState {
	return {
		x: 10,
		y: 20,
		left: 0,
		w: 60,
		hlTop: 0,
		hlBottom: 14,
		quote: "Bonjour",
		context: "Bonjour le monde",
		messageId: "m1" as ChatMsgId,
		range: null,
		...over
	};
}

describe("annotate", () => {
	it("starting over submits the composed draft first", () => {
		const { mode, calls, getPending, setPending, setDraft } = harness({
			phone: true
		});
		const old = note({ id: "old" as AnnotationId, quote: "Hola" });
		setPending(old);
		setDraft("old?");
		mode.selMenu = menu();
		mode.annotate("new?");
		// First filing is the old draft (its own comment), then the
		// new quote becomes pending.
		expect(calls.filed[0]).toEqual({ pending: old, draft: "old?" });
		expect(calls.asks[0]).toBe("old");
		expect(getPending()?.quote).toBe("Bonjour");
	});

	it("re-annotating a span replaces it and opens fresh", () => {
		const {
			mode,
			calls,
			getAnnotations,
			getPending,
			setAnnotations,
			setHighlight
		} = harness({ phone: true });
		const dupe = note({
			id: "dupe" as AnnotationId,
			messageId: "m1" as ChatMsgId,
			quote: "Bonjour",
			at: 0,
			answer: "hello"
		});
		setAnnotations([dupe]);
		setHighlight("dupe" as AnnotationId);
		mode.answerPop = {
			id: "dupe" as AnnotationId,
			anchor: { left: 0, top: 0, right: 1, bottom: 1 },
			clearTop: 0,
			column: { left: 0, right: 1000 },
			pointX: 0,
			w: 300,
			gap: 3
		};
		mode.answerTimer = setTimeout(() => {}, 10_000);
		mode.selMenu = menu();
		mode.annotate();
		// The answered note stands until the new wording files (an
		// Esc leaves it as it was); its card and highlight close.
		expect(getAnnotations()).toEqual([dupe]);
		expect(getPending()?.quote).toBe("Bonjour");
		expect(mode.answerPop).toBeNull();
		expect(mode.answerTimer).toBeNull();
		expect(calls.promptEdits).toEqual([""]);
	});

	it("A over a note still on the wire files nothing, and says so", () => {
		const { mode, calls, getAnnotations, getPending, setAnnotations } = harness(
			{ phone: true }
		);
		const waiting = note({
			id: "blue" as AnnotationId,
			messageId: "m1" as ChatMsgId,
			quote: "Bonjour",
			at: 0
		});
		setAnnotations([waiting]);
		mode.selMenu = menu();
		mode.annotate("", true);
		expect(getAnnotations()).toEqual([waiting]);
		expect(getPending()).toBeNull();
		expect(mode.selMenu).toBeNull();
		expect(calls.filed).toEqual([]);
		expect(calls.promptEdits).toEqual([]);
		expect(calls.toasts).toEqual(["Already asking"]);
	});
});

describe("occurrenceFromSelection", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("reads the menu's stored range when the live selection has collapsed", () => {
		document.body.innerHTML =
			'<article id="msg-0"><div class="rendered"><p>en ce lieu, en ce cas</p></div></article>';
		const text = document.querySelector("p")?.firstChild as Text;
		const second = document.createRange();
		second.setStart(text, 12);
		second.setEnd(text, 14);
		expect(second.toString()).toBe("en");
		// The live selection is a caret by Annotate time.
		stubWindow({ rangeCount: 1, isCollapsed: true, getRangeAt: () => second });
		const { mode } = harness({
			messages: [{ id: "m1" } as unknown as ChatMsg]
		});
		const id = "m1" as ChatMsgId;
		expect(mode.occurrenceFromSelection(id, "en", second)).toBe(1);
		// A collapsed live caret alone says nothing: first match.
		expect(mode.occurrenceFromSelection(id, "en")).toBe(0);
	});
});

describe("selection menu position", () => {
	it("follows a moving highlight and drops a range outside the document", () => {
		const { mode } = harness();
		const text = document.createTextNode("Bonjour");
		document.body.appendChild(text);
		const range = document.createRange();
		range.selectNodeContents(text);
		range.getBoundingClientRect = () => new DOMRect(120, 180, 68, 20);
		mode.selMenu = menu({ range });
		mode.trackSelMenu();
		expect(mode.selMenu).toMatchObject({ left: 120, w: 68 });
		const current = mode.selMenu;
		mode.trackSelMenu();
		expect(mode.selMenu).toBe(current);
		const outside = document.createTextNode("detached");
		range.selectNodeContents(outside);
		mode.trackSelMenu();
		expect(mode.selMenu).toBeNull();
		text.remove();
	});
});
