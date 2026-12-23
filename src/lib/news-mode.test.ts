import { describe, it, expect } from "vitest";
import { NewsMode, type NewsModeDeps } from "./news-mode.svelte";
import type { Attachment } from "./attachments";
import type { PromptEditor } from "./editor";
import type { KeyValueStore } from "./settings";
import type { NewsPanelState } from "./news";

/** Stub deps with call counters; shell-less like the node runtime. */
function harness(
	phone = false,
	reply: ((prompt: string) => Promise<string>) | null = null
): {
	mode: NewsMode;
	calls: {
		park: number;
		restore: number;
		sends: number;
		toasts: string[];
		errors: string[];
		seeds: string[];
		ticks: number;
		denials: number;
	};
	setEditorText: (text: string | null) => void;
	setAttachments: (next: Attachment[]) => void;
	storage: KeyValueStore;
} {
	const calls = {
		park: 0,
		restore: 0,
		sends: 0,
		toasts: [] as string[],
		errors: [] as string[],
		seeds: [] as string[],
		ticks: 0,
		denials: 0
	};
	let editorText: string | null = null;
	let attachments: Attachment[] = [];
	const backing = new Map<string, string>();
	const storage: KeyValueStore = {
		getItem: (k) => backing.get(k) ?? null,
		setItem: (k, v) => void backing.set(k, v)
	};
	const deps: NewsModeDeps = {
		getEditor: () =>
			editorText === null
				? null
				: ({ getText: () => editorText } as unknown as PromptEditor),
		getAttachments: () => attachments,
		setAttachments: (next) => {
			attachments = next;
		},
		seedComposer: (text) => {
			calls.seeds.push(text);
		},
		toast: (message) => {
			calls.toasts.push(message);
		},
		toastError: (message) => {
			calls.errors.push(message);
		},
		tapTick: () => {
			calls.ticks++;
		},
		denyBuzz: () => {
			calls.denials++;
		},
		resolveProvider: async () =>
			reply
				? ({
						chat: async (msgs: { content: string }[]) => ({
							content: await reply(msgs[0]!.content)
						})
					} as unknown as Awaited<ReturnType<NewsModeDeps["resolveProvider"]>>)
				: null,
		getStorage: () => storage,
		isPhone: () => phone,
		parkPrompt: () => {
			calls.park++;
		},
		restorePrompt: () => {
			calls.restore++;
		},
		requestSend: () => {
			calls.sends++;
		}
	};
	return {
		mode: new NewsMode(deps),
		calls,
		setEditorText: (text) => {
			editorText = text;
		},
		setAttachments: (next) => {
			attachments = next;
		},
		storage
	};
}

function readyPanel(over: Partial<NewsPanelState> = {}): NewsPanelState {
	return {
		code: "fr",
		langName: "French",
		regions: [
			{ gl: "FR", label: "France" },
			{ gl: "CA", label: "Canada" }
		],
		region: "FR",
		status: "ready",
		stories: [{ title: "Titre", source: "Desk", link: "link-1", snippet: "" }],
		error: "",
		fallback: false,
		...over
	};
}

describe("staging a story", () => {
	it("surfaces an article that can't be read, retry stages again", async () => {
		const { mode } = harness();
		mode.news = readyPanel();
		mode.actions.pick("link-1");
		// Shell-less: the article fetch fails honestly.
		await new Promise((r) => setTimeout(r, 0));
		expect(mode.staged?.article).toBe("error");
		expect(mode.staged?.error).toContain("app shell");
		mode.actions.retry();
		expect(mode.staged?.article).toBe("loading");
		expect(mode.news?.status).toBe("ready");
	});
});

describe("switchNewsRegion", () => {
	it("refuses a translated region without a key", async () => {
		const { mode, calls } = harness();
		mode.news = readyPanel({
			regions: [
				...readyPanel().regions,
				{ gl: "US", label: "U.S.", translate: true }
			]
		});
		await mode.switchNewsRegion("US");
		expect(mode.news?.region).toBe("FR");
		expect(mode.news?.status).toBe("ready");
		expect(calls.toasts).toEqual([
			"Set an API key to translate U.S. headlines."
		]);
		expect(calls.denials).toBe(1);
		expect(calls.ticks).toBe(0);
	});
});

describe("translatePending", () => {
	const pending = (n: number) =>
		Array.from({ length: n }, (_, i) => ({
			title: `Headline ${i + 1}`,
			source: "Desk",
			link: `l${i + 1}`,
			snippet: "",
			pending: true as const
		}));
	const flush = () => new Promise((r) => setTimeout(r, 0));

	it("leaves a failed batch pending so it can ask again", async () => {
		let fail = true;
		const { mode } = harness(true, async () => {
			if (fail) throw new Error("down");
			return "1. Un\n2. Deux\n3. Trois";
		});
		mode.news = readyPanel({ stories: pending(3) });
		mode.translatePending("l1");
		await flush();
		expect(mode.news?.stories.every((s) => s.pending)).toBe(true);
		fail = false;
		mode.translatePending("l1");
		await flush();
		expect(mode.news?.stories.map((s) => s.title)).toEqual([
			"Un",
			"Deux",
			"Trois"
		]);
	});

	it("drops a batch that lands after the desk changed", async () => {
		let answer: (text: string) => void = () => {};
		const { mode } = harness(
			true,
			() => new Promise<string>((r) => (answer = r))
		);
		mode.news = readyPanel({ stories: pending(1) });
		mode.translatePending("l1");
		await flush();
		mode.newsSeq++;
		answer("1. Un");
		await flush();
		expect(mode.news?.stories[0]?.pending).toBe(true);
	});
});

describe("launchNewsSession", () => {
	it("still blocks on staged attachments (never silently dropped)", async () => {
		const { mode, calls, setEditorText, setAttachments } = harness();
		mode.news = readyPanel();
		setEditorText("");
		setAttachments([{ id: "a" } as unknown as Attachment]);
		await mode.launchNewsSession("link-1", "talk", "B2", "medium");
		expect(calls.errors).toEqual([
			"Remove attachments first — the story brings its own article."
		]);
		expect(calls.denials).toBe(1);
		expect(mode.news?.status).toBe("ready");
		expect(mode.newsBusy).toBeNull();
	});
});
