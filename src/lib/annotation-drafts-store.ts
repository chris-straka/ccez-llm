/**
 * Draft annotation storage: per-chat localStorage load/save with
 * shape validation. Split out of annotations.ts (section C).
 */
import type {
	Annotation,
	AnnotationFollowUp,
	StoryAnchor
} from "./annotations";
import { cleanWordCard } from "./word-card";
import { preserveDamaged, queueHistoryWrite } from "./history-storage";
import { mergeRows, readArchive } from "./chat-archive";
import { reportSaveFailure } from "./save-failure";

/**
 * Draft annotations persist per chat across restarts (live extras, not
 * the baked blocks older messages carry; filed notes outlive sends).
 * Shape-checked on the way back in: corrupt entries drop, valid ones
 * restore; quotes that no longer match simply list without a badge,
 * never an error.
 */
export const DRAFT_KEY = "ccez-llm-annotations-v1";
/** Pre-rename key (ccez-studio era): read once, then saves move to DRAFT_KEY. */
export const LEGACY_DRAFT_KEY = "ccez-studio-annotations-v1";

function validStoryAnchor(raw: unknown): StoryAnchor | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const s = raw as Partial<StoryAnchor>;
	if (typeof s.link !== "string" || !s.link) return undefined;
	if (
		typeof s.title !== "string" ||
		typeof s.outlet !== "string" ||
		typeof s.lang !== "string"
	)
		return undefined;
	return {
		link: s.link,
		title: s.title,
		outlet: s.outlet,
		lang: s.lang,
		...(typeof s.langName === "string" && s.langName
			? { langName: s.langName }
			: {})
	};
}

/** A stored follow-up thread, answered replies only: one still on
the wire when the app closed has nothing to show (its text is lost
with the request, like a pending note). */
function cleanThread(raw: unknown): { thread: AnnotationFollowUp[] } | null {
	if (!Array.isArray(raw)) return null;
	const thread: AnnotationFollowUp[] = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") continue;
		const f = item as Partial<AnnotationFollowUp>;
		if (typeof f.q !== "string" || typeof f.a !== "string" || !f.a) continue;
		thread.push({
			q: f.q,
			a: f.a,
			...(typeof f.answeredAt === "number" ? { answeredAt: f.answeredAt } : {})
		});
	}
	return thread.length > 0 ? { thread } : null;
}

/** A stored word card, shape-checked like the rest (only beside an
answer: the card is how that answer renders). */
function cleanCard(
	raw: unknown,
	quote: string,
	answer: unknown
): Pick<Annotation, "card"> {
	if (typeof answer !== "string" || !answer) return {};
	const card = cleanWordCard(raw, quote);
	return card ? { card } : {};
}

export function cleanDraftList(raw: unknown): Annotation[] {
	if (!Array.isArray(raw)) return [];
	const out: Annotation[] = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") continue;
		const a = item as Partial<Annotation>;
		if (typeof a.id !== "string") continue;
		const messageId = typeof a.messageId === "string" ? a.messageId : undefined;
		const story = validStoryAnchor(a.story);
		if (!messageId && !story) continue;
		if (typeof a.quote !== "string" || typeof a.comment !== "string") continue;
		out.push({
			id: a.id,
			...(a.manualRetry === true ? { manualRetry: true } : {}),
			...(typeof a.answeredAt === "number" ? { answeredAt: a.answeredAt } : {}),
			...(messageId ? { messageId } : {}),
			...(story ? { story } : {}),
			...(messageId && a.aidScope === "tashkeel"
				? { aidScope: a.aidScope }
				: {}),
			quote: a.quote,
			comment: a.comment,
			at: typeof a.at === "number" ? a.at : 0,
			// Answers persist with drafts like the comment: a reload
			// must not un-ask an answered annotation back to blue.
			...(typeof a.answer === "string" && a.answer ? { answer: a.answer } : {}),
			...(cleanThread(a.thread) ?? {}),
			...cleanCard(a.card, a.quote, a.answer),
			...(typeof a.listForm === "string" &&
			a.listForm.trim() &&
			a.listForm.length <= 80
				? { listForm: a.listForm.trim() }
				: {})
		});
	}
	return out;
}

export function loadDraftAnnotations(chatId: string): Annotation[] {
	try {
		if (typeof localStorage === "undefined") return [];
		const raw =
			localStorage.getItem(DRAFT_KEY) ?? localStorage.getItem(LEGACY_DRAFT_KEY);
		if (!raw) return [];
		const record = JSON.parse(raw) as Record<string, unknown>;
		return cleanDraftList(record?.[chatId]);
	} catch {
		return [];
	}
}

/** Save the caller's changes relative to its own last snapshot. A
 * replacement without a baseline is reserved for deliberate clears
 * and callers which just read the file synchronously. */
export function saveDraftAnnotations(
	chatId: string,
	list: Annotation[],
	knownIds: string[],
	before?: Annotation[]
): boolean {
	try {
		if (typeof localStorage === "undefined") return false;
		const raw =
			localStorage.getItem(DRAFT_KEY) ?? localStorage.getItem(LEGACY_DRAFT_KEY);
		let record: Record<string, unknown>;
		try {
			const parsed: unknown = JSON.parse(raw ?? "{}");
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
				throw new Error("Expected annotations by chat");
			record = Object.fromEntries(Object.entries(parsed));
		} catch {
			if (raw !== null && !preserveDamaged(localStorage, "notes", raw))
				return false;
			record = {};
		}
		const value = Object.hasOwn(record, chatId) ? record[chatId] : undefined;
		const saved = cleanDraftList(value);
		if (
			raw !== null &&
			value !== undefined &&
			(!Array.isArray(value) || value.length !== saved.length) &&
			!preserveDamaged(localStorage, "notes", raw)
		)
			return false;
		const next = before ? mergeRows(before, list, saved) : list;
		if (next.length === 0) delete record[chatId];
		else
			Object.defineProperty(record, chatId, {
				value: next,
				enumerable: true,
				configurable: true
			});
		// Only explicit maintenance writes may prune orphans. A stale
		// tab's normal autosave cannot know which chats still exist.
		if (!before) {
			const unknown = Object.keys(record).filter(
				(key) => !knownIds.includes(key)
			);
			if (unknown.length) {
				const archive: unknown = JSON.parse(readArchive(localStorage) ?? "[]");
				if (Array.isArray(archive)) {
					const stored = new Set(
						(archive as { id?: string }[]).map((row) => row?.id)
					);
					for (const key of unknown) if (!stored.has(key)) delete record[key];
				}
			}
		}
		localStorage.setItem(DRAFT_KEY, JSON.stringify(record));
		return true;
	} catch {
		reportSaveFailure();
		return false;
	}
}

/** A chat can be switched out and back before the browser gives this
 * tab the write lock. Retain the pending local view until it lands. */
export function createDraftStore() {
	const entries = new Map<
		string,
		{ base: Annotation[]; pending?: Annotation[]; failed?: boolean }
	>();
	function read(id: string) {
		const pending = entries.get(id)?.pending;
		if (pending) return pending;
		const list = loadDraftAnnotations(id);
		entries.set(id, { base: list });
		return list;
	}
	function save(
		id: string,
		list: Annotation[],
		ids: string[],
		discard = false
	) {
		const entry = entries.get(id) ?? { base: [] };
		const snapshot = cleanDraftList(JSON.parse(JSON.stringify(list)));
		if (
			!discard &&
			!entry.failed &&
			JSON.stringify(entry.pending ?? entry.base) === JSON.stringify(snapshot)
		)
			return;
		entries.set(id, entry);
		entry.pending = snapshot;
		entry.failed = false;
		queueHistoryWrite(() => {
			if (entry.pending !== snapshot) return;
			if (
				saveDraftAnnotations(
					id,
					snapshot,
					ids,
					discard ? undefined : entry.base
				)
			) {
				entries.delete(id);
				if (!discard) entries.set(id, { base: snapshot });
			} else entry.failed = true;
		});
	}
	return { read, save };
}
