import { trimPointIndex, type Chat } from "./chat";
import { findMessageIndices, findQueryFor, matchedText } from "./chatSearch";
import { emptyFind, stepFindCursor } from "./find";

/** The cursor counts only visible matches. Landing changes the page's
 * selection but keeps keyboard focus in the field. */
export function createThreadFind(
	current: () => Chat,
	land: (index: number, text: string | null) => void
) {
	const state = $state(emptyFind());
	const hits = $derived.by(() => {
		if (!state.open) return [];
		const chat = current();
		const floor = Math.max(trimPointIndex(chat), 0);
		return findMessageIndices(
			chat.messages.map((m) => m.content),
			state.query
		).filter((i) => i >= floor);
	});

	function select(cursor: number) {
		state.cursor = cursor;
		const index = hits[cursor];
		if (index === undefined) return;
		const msg = current().messages[index];
		if (msg) land(index, matchedText(msg.content, state.query));
	}

	/** On phones, continue from a palette hit without raising the keyboard.
	 * The chat can have more matches than its visible (trimmed) thread. */
	function openAt(chat: Chat, query: string, index: number): boolean {
		const text = findQueryFor(query);
		const stops = findMessageIndices(
			chat.messages.map((m) => m.content),
			text
		);
		if (stops.length < 2 || !stops.includes(index)) return false;
		Object.assign(state, { open: true, query: text, cursor: 0 });
		requestAnimationFrame(() => {
			if (state.open && current().id === chat.id && state.query === text)
				select(Math.max(hits.indexOf(index), 0));
		});
		return true;
	}

	return {
		state,
		get count() {
			return hits.length;
		},
		openAt,
		open() {
			state.open = true;
			state.cursor = 0;
		},
		input: (text: string) => {
			state.query = text;
			select(0);
		},
		step: (delta: 1 | -1) => {
			if (hits.length) select(stepFindCursor(hits.length, state.cursor, delta));
		},
		// An outside press hides the bar but preserves the query for Cmd+F.
		hide() {
			state.open = false;
		},
		close() {
			Object.assign(state, emptyFind());
		}
	};
}
