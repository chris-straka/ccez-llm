import type { KeyValueStore } from "./settings";
import { reportSaveFailure } from "./save-failure";

export const recoveryKeys = {
	chats: "ccez-llm-recovery-chats-v1",
	notes: "ccez-llm-recovery-notes-v1"
} as const;

/** A failed copy must abort the primary write. Never replace an earlier
 * recovery file to make room for a newer one. */
export function preserveDamaged(
	store: KeyValueStore,
	kind: keyof typeof recoveryKeys,
	raw: string
) {
	const key = recoveryKeys[kind];
	try {
		const existing = store.getItem(key);
		if (existing === raw) return true;
		if (existing !== null) throw new Error("Unclaimed recovery file");
		store.setItem(key, raw);
		if (store.getItem(key) !== raw) throw new Error("Copy failed");
		reportSaveFailure(
			"Some saved data could not be read. A recovery copy is available in Settings."
		);
		return true;
	} catch {
		reportSaveFailure(
			"Could not make a recovery copy. The original is untouched. New changes are only in memory."
		);
		return false;
	}
}

/** Browser tabs share a single writer for the chat and annotation files.
 * Preserve synchronous reads for native storage and drain before pagehide. */
const writes = new Set<() => void>();
export function flushHistoryWrites() {
	window.removeEventListener("pagehide", flushHistoryWrites);
	const batch = [...writes];
	writes.clear();
	for (const write of batch) write();
}
export function queueHistoryWrite(write: () => void) {
	if (
		typeof window === "undefined" ||
		window.__TAURI_INTERNALS__ ||
		window.__TAURI__ ||
		!navigator.locks
	) {
		write();
		return;
	}
	const queued = writes.size > 0;
	writes.add(write);
	if (queued) return;
	window.addEventListener("pagehide", flushHistoryWrites, { once: true });
	void navigator.locks
		.request("ccez-llm-chats-v1", flushHistoryWrites)
		.catch(flushHistoryWrites);
}
