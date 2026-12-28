import type { Chat, ChatMsg } from "./chat";
import type { KeyValueStore } from "./settings";
import { preserveDamaged, queueHistoryWrite } from "./history-storage";
import { createReplyRecovery } from "./reply-recovery";
import { reportSaveFailure } from "./save-failure";

export const CHAT_STORAGE_KEY = "ccez-llm-chats-v1";
const LEGACY_KEY = "ccez-studio-chats-v1";
const conflict = () =>
	reportSaveFailure(
		"This conversation changed in another tab. Some edits are only in this tab. Copy them before reloading."
	);

export function readArchive(store: KeyValueStore) {
	return store.getItem(CHAT_STORAGE_KEY) ?? store.getItem(LEGACY_KEY);
}

function same(a: unknown, b: unknown) {
	return JSON.stringify(a) === JSON.stringify(b);
}

/** Apply only this tab's edits to the latest saved IDs. The on-disk order
 * wins for existing rows. Independent appends stay in commit order. */
export function mergeRows<T extends { id: string }>(
	base: T[],
	local: T[],
	saved: T[],
	combine?: (before: T, edited: T, current: T) => T
): T[] {
	const previous = new Map(base.map((row) => [row.id, row]));
	const changes = new Map(local.map((row) => [row.id, row]));
	const result: T[] = [];
	for (const current of saved) {
		const before = previous.get(current.id);
		const edited = changes.get(current.id);
		changes.delete(current.id);
		if (!before || same(before, edited)) {
			result.push(current);
		} else if (same(before, current) || same(edited, current)) {
			if (edited) result.push(edited);
		} else if (edited && combine) {
			result.push(combine(before, edited, current));
		} else {
			// A competing edit or delete of the same message has no safe merge.
			conflict();
			result.push(current);
		}
	}
	for (const row of changes.values()) {
		const before = previous.get(row.id);
		if (!before) result.push(row);
		else if (!same(before, row)) conflict(); // Deleted by another tab.
	}
	return result;
}

/** A send saves its question immediately and its reply later. Another
 * tab may have added a whole turn in between. Put the new answer beside
 * its question without disturbing other rows or reviving a deleted one. */
function mergeMessages(
	before: ChatMsg[],
	edited: ChatMsg[],
	current: ChatMsg[]
) {
	const rows = mergeRows(before, edited, current);
	const question = before.at(-1);
	if (question?.role !== "user") return rows;
	const localIndex = edited.findIndex((m) => m.id === question.id);
	if (localIndex < 0) return rows;
	const reply = edited[localIndex + 1];
	if (reply?.role !== "assistant") return rows;
	const promptAt = rows.findIndex((m) => m.id === question.id);
	const replyAt = rows.findIndex((m) => m.id === reply.id);
	if (promptAt >= 0 && replyAt > promptAt + 1) {
		const [answer] = rows.splice(replyAt, 1);
		rows.splice(promptAt + 1, 0, answer!);
	}
	return rows;
}

function mergeChat(before: Chat, edited: Chat, current: Chat): Chat {
	const result = { ...current };
	for (const key of new Set([
		...Object.keys(before),
		...Object.keys(edited)
	] as (keyof Chat)[])) {
		if (key === "messages" || same(before[key], edited[key])) continue;
		if (!(key in edited)) delete result[key];
		else Object.assign(result, { [key]: edited[key] });
	}
	result.messages = mergeMessages(
		before.messages,
		edited.messages,
		current.messages
	);
	return result;
}

/** Keep the last local snapshot separate from the shared archive. Applying
 * a merged snapshot to the live UI would replace in-flight message objects,
 * and using it as the local baseline would delete unseen chats on the next save. */
export function createChatSaver(
	initial: Chat[],
	raw: string | null,
	decode: (data: string, onDamage?: () => void) => Chat[],
	damaged = false
) {
	const recovery = createReplyRecovery();
	let previous = JSON.stringify(initial);
	let unchanged: string | null | undefined = raw;
	function commit(store: KeyValueStore, next: string) {
		try {
			const latest = readArchive(store);
			if (
				damaged &&
				latest !== null &&
				latest === unchanged &&
				!preserveDamaged(store, "chats", latest)
			)
				return;
			const data =
				latest === previous || latest === unchanged
					? next
					: JSON.stringify(
							mergeRows(
								JSON.parse(previous) as Chat[],
								JSON.parse(next) as Chat[],
								latest !== null
									? decode(latest, () => {
											throw new Error("History changed and cannot be decoded");
										})
									: [],
								mergeChat
							)
						);
			store.setItem(CHAT_STORAGE_KEY, data);
			previous = next;
			unchanged = undefined;
			damaged = false;
		} catch {
			// Do not advance the baseline on a failed read or write.
			reportSaveFailure();
		}
	}
	let pending: (() => void) | undefined;
	function flush() {
		const write = pending;
		pending = undefined;
		write?.();
	}
	const save = (chats: Chat[], store: KeyValueStore, web: boolean) => {
		const next = JSON.stringify(recovery.snapshot(chats));
		if (!web) return commit(store, next);
		pending = () => commit(store, next);
		queueHistoryWrite(flush);
	};
	// The backup importer writes new chats under the same lock. Mark
	// those rows as known so the first edit after restore is applied.
	return Object.assign(save, {
		watchReply: recovery.watch,
		includeImported(chats: Chat[]) {
			previous = JSON.stringify([
				...(JSON.parse(previous) as Chat[]),
				...chats
			]);
			unchanged = undefined;
		}
	});
}
