/** In-chat find state. The thread-find controller derives matches from the visible messages. */
export interface FindState {
	open: boolean;
	query: string;
	cursor: number;
}

/** Closed bar with a cleared query and cursor. */
export function emptyFind(): FindState {
	return { open: false, query: "", cursor: 0 };
}

/**
 * Cycle the hit cursor past either end. The total stays positive — the
 * body only steps with hits, so zero is not a case here.
 */
export function stepFindCursor(
	total: number,
	cursor: number,
	delta: 1 | -1
): number {
	return (((cursor + delta) % total) + total) % total;
}
