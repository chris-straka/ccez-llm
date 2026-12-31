/** Optional native Words service. Only a successful server preview can authorize a save. */
import type { ExpectedReading, Selection } from "@ccez/words-client";
import { tauriBackendAvailable } from "./secrets";
import { WORDS_PACKS } from "./dict-manager";

export type DictionaryOwner = "android" | "mac";

async function call(request: Record<string, unknown>): Promise<string | null> {
	if (!tauriBackendAvailable()) return null;
	try {
		const { invoke } = await import("@tauri-apps/api/core");
		return await invoke<string | null>("words_dictionary", { request });
	} catch {
		return null;
	}
}

export async function dictionaryOwner(): Promise<DictionaryOwner | null> {
	const service = await call({ action: "available" });
	return service === "android" || service === "mac" ? service : null;
}

/** On opening the dictionary manager only. No term or chat is supplied. */
export async function macPackList() {
	const result = await call({
		action: "installed",
		languages: [...WORDS_PACKS]
	});
	return result == null ? null : result.split(",").filter(Boolean);
}

export async function installMacPack(lang: string) {
	return (
		WORDS_PACKS.has(lang) && (await call({ action: "install", lang })) === lang
	);
}

// Never send the rest of a queued star or annotation to the provider.
function wire({
	lang,
	sentence,
	term,
	start,
	translation
}: Selection): Selection {
	return {
		lang,
		sentence,
		term,
		start,
		...(translation ? { translation } : {})
	};
}

export function privateCue({ sentence, translation }: Selection): boolean {
	return /\b(?:bearer\s+\S+|(?:password|passphrase|api[_ -]?key|access[_ -]?token|authorization)\s*[:=]|(?:sk|ghp|github_pat|sk_live)[-_][\w-]{12,})/iu.test(
		sentence + "\n" + (translation ?? "")
	);
}

async function ask(
	action: "hint" | "resolve" | "sync" | "invalidate",
	selection: Selection,
	signal?: AbortSignal,
	extra?: Record<string, unknown>
) {
	if (signal?.aborted || privateCue(selection)) return null;
	const id = crypto.randomUUID();
	const close = () => void call({ action: "close", id });
	signal?.addEventListener("abort", close, { once: true });
	try {
		const answer = await call({
			action,
			id,
			selection: wire(selection),
			...extra
		});
		return signal?.aborted ? null : answer;
	} finally {
		signal?.removeEventListener("abort", close);
	}
}

/** Reconcile any direct answer before asking the original server to preview a queued edit. */
export async function syncShared(selection: Selection) {
	if ((await dictionaryOwner()) === "android") await ask("sync", selection);
}

export async function rejectShared(
	selection: Selection,
	expected: ExpectedReading
) {
	if ((await dictionaryOwner()) === "android") {
		await ask("invalidate", selection, undefined, {
			reading: { word: expected.word, meaning: expected.meaning, status: "new" }
		});
	}
}

async function observe(signal: AbortSignal, corrected: () => void) {
	try {
		const { listen } = await import("@tauri-apps/api/event");
		if (signal.aborted) return;
		const stop = await listen("words-reading", () => {
			if (!signal.aborted) corrected();
		});
		if (signal.aborted) return stop();
		const id = crypto.randomUUID();
		await call({ action: "watch", id });
		const close = () => {
			stop();
			void call({ action: "close", id });
		};
		if (signal.aborted) close();
		else signal.addEventListener("abort", close, { once: true });
	} catch {
		// Older apps can still show a one-shot hint.
	}
}

/** Called only after a temporary failure of an explicit preview. Initial
 * dictionary and correction reads are local. Only resolve can run inference. */
export async function showFallback(
	selection: Selection,
	signal: AbortSignal,
	prepare: boolean,
	display: (meaning: string) => void,
	legacy: () => Promise<string | undefined>
) {
	if (signal.aborted || privateCue(selection)) return;
	const owner = await dictionaryOwner();
	if (signal.aborted) return;
	let revision = 0;
	let visible = false;
	const show = (meaning: string | null | undefined, at: number) => {
		if (meaning && !signal.aborted && at === revision) {
			visible = true;
			display(meaning);
		}
	};
	if (owner === "android") {
		await observe(signal, () => {
			const at = ++revision;
			void ask("hint", selection, signal, { prepare: false }).then((meaning) =>
				show(meaning, at)
			);
		});
	}
	if (owner) {
		const at = revision;
		show(await ask("hint", selection, signal, { prepare }), at);
	}
	if (!visible && !signal.aborted) {
		const at = revision;
		show(await legacy().catch(() => undefined), at);
	}
	if (owner === "android" && !signal.aborted && revision === 0)
		show(await ask("resolve", selection, signal), 0);
}
