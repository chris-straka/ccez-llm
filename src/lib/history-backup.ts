import {
	cleanDraftList,
	DRAFT_KEY,
	LEGACY_DRAFT_KEY
} from "./annotation-drafts-store";
import { newAnnotationId, type Annotation } from "./annotations";
import {
	decodeChats,
	newChatId,
	newChatMsgId,
	type Chat,
	type ChatState
} from "./chat";
import { CHAT_STORAGE_KEY, readArchive } from "./chat-archive";
import {
	queueHistoryWrite,
	recoveryKeys,
	preserveDamaged
} from "./history-storage";
import {
	defaultSettings,
	parseSettings,
	serializeSettings,
	STORAGE_KEY,
	type AppSettings
} from "./settings";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const format = "ccez-llm-backup";
const version = 1;

// Only presentation and study preferences travel. Provider credentials,
// endpoints, capture permissions and destructive retention never follow a file.
const portable = [
	"systemPrompt",
	"voiceLang",
	"replyLang",
	"voiceLangPinned",
	"vim",
	"fontScale",
	"chatWidth",
	"promptScale",
	"annPopScale",
	"uiScale",
	"promptWidth",
	"ownBubble",
	"ownInk",
	"hoverUserActions",
	"hoverAssistantActions",
	"scaleActionsWithFont",
	"showMessageButtons",
	"messageGap",
	"lineHeight",
	"readerMode",
	"readerWords",
	"voiceSpeed",
	"voiceVolume",
	"listenVolume",
	"promptIdleSec",
	"theme",
	"lightStyle",
	"darkStyle",
	"hideMessages",
	"hideButtons",
	"foldOnSwipe",
	"autoFoldAssistant",
	"autoFoldOwn",
	"hapticsEnabled",
	"annotationAnswersInPassageLang",
	"wordCardDictionaries",
	"dictionarySkip",
	"correctByDefault",
	"aiTitles"
] as const satisfies readonly (keyof AppSettings)[];

function preferences(source: Partial<AppSettings>) {
	return Object.fromEntries(
		portable.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]])
	) as Partial<AppSettings>;
}

export interface HistoryBackup {
	chats: Chat[];
	notes: Record<string, Annotation[]>;
	preferences: Partial<AppSettings>;
}

function requireValid(condition: unknown): asserts condition {
	if (!condition) throw new Error("This file contains invalid chat data.");
}
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validId(value: unknown) {
	return (
		typeof value === "string" &&
		value.length > 0 &&
		!Object.hasOwn(Object.prototype, value)
	);
}

function checkedChats(raw: string) {
	const chats = decodeChats(raw, () => requireValid(false));
	const ids = new Set<string>();
	for (const chat of chats) {
		requireValid(validId(chat.id) && !ids.has(chat.id));
		ids.add(chat.id);
		for (const value of [
			chat.title,
			chat.summary,
			chat.trimmedThrough,
			chat.summaryThrough
		])
			requireValid(value === undefined || typeof value === "string");
		if (chat.listen)
			requireValid(
				Array.isArray(chat.listen.clips) &&
					chat.listen.clips.every((c) => typeof c?.text === "string") &&
					typeof chat.listen.videoId === "string" &&
					typeof chat.listen.lang === "string"
			);
		const messages = new Set<string>();
		for (const m of chat.messages) {
			requireValid(
				m &&
					validId(m.id) &&
					!messages.has(m.id) &&
					(m.role === "user" || m.role === "assistant") &&
					typeof m.content === "string"
			);
			messages.add(m.id);
			requireValid(m.error == null || typeof m.error === "string");
			if (m.attachments !== undefined)
				requireValid(
					Array.isArray(m.attachments) &&
						m.attachments.every(
							(a) =>
								a &&
								typeof a.name === "string" &&
								typeof a.id === "string" &&
								(a.kind === "text"
									? typeof a.text === "string"
									: a.kind === "image" &&
										typeof a.dataUrl === "string" &&
										a.dataUrl.startsWith("data:image/"))
						)
				);
			if (m.pasteFolds !== undefined)
				requireValid(
					Array.isArray(m.pasteFolds) &&
						m.pasteFolds.every(
							(f) => Number.isInteger(f?.start) && Number.isInteger(f.end)
						)
				);
			if (m.webCalls !== undefined) requireValid(Array.isArray(m.webCalls));
			if (m.webCited !== undefined)
				requireValid(
					Array.isArray(m.webCited) &&
						m.webCited.every((url) => typeof url === "string")
				);
			if (m.clip)
				requireValid(
					chat.listen &&
						Number.isInteger(m.clip.i) &&
						chat.listen.clips[m.clip.i]
				);
		}
	}
	return chats;
}
function checkedNotes(value: unknown) {
	requireValid(record(value));
	const notes: Record<string, Annotation[]> = {};
	for (const [id, rows] of Object.entries(value)) {
		requireValid(validId(id) && Array.isArray(rows));
		const cleaned = cleanDraftList(rows);
		requireValid(
			cleaned.length === rows.length &&
				new Set(cleaned.map((a) => a.id)).size === rows.length
		);
		notes[id] = cleaned;
	}
	return notes;
}

function rawNotes(store: Store) {
	return store.getItem(DRAFT_KEY) ?? store.getItem(LEGACY_DRAFT_KEY);
}

/** Make damaged files downloadable even before the first write has
 * moved them aside, including when the browser has no free space. */
export function recoveryFiles(store: Store) {
	const files: Partial<Record<keyof typeof recoveryKeys, string>> = {};
	for (const kind of ["chats", "notes"] as const) {
		const existing = store.getItem(recoveryKeys[kind]);
		if (existing !== null) files[kind] = existing;
		const raw = kind === "chats" ? readArchive(store) : rawNotes(store);
		if (raw === null) continue;
		try {
			if (kind === "chats") checkedChats(raw);
			else checkedNotes(JSON.parse(raw));
		} catch {
			files[kind] = raw;
		}
	}
	return files;
}

function savedHistory(store: Store) {
	return {
		chats: checkedChats(readArchive(store) ?? "[]"),
		notes: checkedNotes(JSON.parse(rawNotes(store) ?? "{}"))
	};
}

export function exportHistory(store: Store, settings: AppSettings) {
	const { chats, notes } = savedHistory(store);
	const ids = new Set<string>(chats.map((c) => c.id));
	return JSON.stringify(
		{
			format,
			version,
			createdAt: new Date().toISOString(),
			chats,
			notes: Object.fromEntries(
				Object.entries(notes).filter(([id]) => ids.has(id))
			),
			preferences: preferences(settings)
		},
		(key, value: unknown) =>
			key === "apiKey" || key === "pendingPractice" ? undefined : value
	);
}

export function parseBackup(text: string): HistoryBackup {
	const raw: unknown = JSON.parse(text, (key, value: unknown) => {
		if (
			[
				"__proto__",
				"prototype",
				"constructor",
				"apiKey",
				"pendingPractice"
			].includes(key)
		)
			throw new Error("Unexpected field in backup.");
		return value;
	});
	if (!record(raw) || raw.format !== format || raw.version !== version)
		throw new Error("Choose a Ccez LLM backup (version 1).");
	requireValid(Array.isArray(raw.chats) && record(raw.preferences));
	const chats = checkedChats(JSON.stringify(raw.chats));
	const notes = checkedNotes(raw.notes);
	const ids = new Set<string>(chats.map((c) => c.id));
	requireValid(Object.keys(notes).every((id) => ids.has(id)));
	const values = preferences(raw.preferences);
	const defaults = defaultSettings();
	for (const k of portable) {
		if (!Object.hasOwn(values, k)) continue;
		const value = values[k];
		if (k === "replyLang")
			requireValid(value === null || typeof value === "string");
		else if (k === "dictionarySkip")
			requireValid(
				Array.isArray(value) && value.every((item) => typeof item === "string")
			);
		else requireValid(typeof value === typeof defaults[k]);
	}
	const checked = parseSettings(JSON.stringify(values));
	const prefs = Object.fromEntries(
		portable.filter((k) => Object.hasOwn(values, k)).map((k) => [k, checked[k]])
	);
	return { chats, notes, preferences: prefs };
}

/** Every restored chat is an independent copy. Rebind the watermarks
 * and word cards, including when restoring into the original profile. */
function copyChat(source: Chat, notes: Annotation[]) {
	const ids = new Map(source.messages.map((m) => [m.id, newChatMsgId()]));
	const chat: Chat = {
		...source,
		id: newChatId(),
		messages: source.messages.map((m) => ({ ...m, id: ids.get(m.id)! }))
	};
	for (const key of ["trimmedThrough", "summaryThrough"] as const) {
		const marker = source[key] && ids.get(source[key]);
		if (marker) chat[key] = marker;
		else delete chat[key];
	}
	const copies = notes.map((a) => ({
		...a,
		id: newAnnotationId(),
		...(!a.answer || a.card?.partial ? { manualRetry: true as const } : {}),
		...(a.messageId
			? { messageId: ids.get(a.messageId) ?? newChatMsgId() }
			: {})
	}));
	return { chat, copies };
}

/** Allow restore even when the destination is why the user needs a
 * backup. Never discard a damaged original to make the import fit. */
function existingChats(store: Store) {
	const raw = readArchive(store);
	if (raw === null) return [];
	let damaged = false;
	let readable: Chat[] = [];
	try {
		readable = decodeChats(raw, () => {
			damaged = true;
		});
	} catch {
		damaged = true;
	}
	if (!damaged) return JSON.parse(raw) as Chat[];
	if (!preserveDamaged(store, "chats", raw))
		throw new Error("Cannot safely replace the damaged chat file.");
	return readable;
}

function existingNotes(store: Store) {
	const raw = rawNotes(store);
	if (raw === null) return {};
	try {
		const original: unknown = JSON.parse(raw);
		if (record(original)) return original;
	} catch {
		// Preserve the original before rebuilding an unreadable index.
	}
	if (!preserveDamaged(store, "notes", raw))
		throw new Error("Cannot safely replace the damaged notes file.");
	return {};
}

export function restoreHistory(
	store: Store,
	state: ChatState,
	settings: AppSettings,
	backup: HistoryBackup,
	applyPreferences: boolean
) {
	if (state.sending)
		throw new Error("Wait for replies to finish before restoring.");
	const additions: Record<string, Annotation[]> = {};
	const added = backup.chats.map((source) => {
		const { chat, copies } = copyChat(source, backup.notes[source.id] ?? []);
		if (copies.length) additions[chat.id] = copies;
		return chat;
	});
	const update: Partial<AppSettings> = applyPreferences
		? preferences(backup.preferences)
		: {};
	// A restore must never immediately delete what it just imported.
	if (added.length) update.keepRecentOnly = false;
	const writes = new Map<string, string>();
	if (added.length) {
		// Retain unrecognized fields on existing conversations.
		if (Object.keys(additions).length) {
			const original = existingNotes(store);
			writes.set(DRAFT_KEY, JSON.stringify({ ...original, ...additions }));
		}
		const original = existingChats(store);
		writes.set(CHAT_STORAGE_KEY, JSON.stringify([...original, ...added]));
	}
	if (Object.keys(update).length)
		writes.set(STORAGE_KEY, serializeSettings({ ...settings, ...update }));
	const previous = new Map<string, string | null>();
	try {
		for (const [key, value] of writes) {
			const old = store.getItem(key);
			store.setItem(key, value);
			previous.set(key, old);
		}
	} catch {
		for (const [key, old] of [...previous].reverse()) {
			if (old === null) store.removeItem(key);
			else store.setItem(key, old);
		}
		throw new Error("Restore failed. Check the available storage space.");
	}
	Object.assign(settings, update);
	state.saveArchive.includeImported(added);
	state.chats = [...state.chats, ...added];
	return added.length;
}

/** Run after queued autosaves and exclude other tabs during the write. */
export function withHistory<T>(action: () => T): Promise<T> {
	return new Promise((resolve, reject) =>
		queueHistoryWrite(() => {
			try {
				resolve(action());
			} catch (error) {
				reject(
					error instanceof Error ? error : new Error("Storage unavailable.")
				);
			}
		})
	);
}
