import { groupHitsByChat, type SearchDoc } from "./chatSearch";
import { ChatSearchStore, createSearchWorker } from "./chatSearchStore";
import { stepFindCursor } from "./find";
import { emptyPalette } from "./palette";

type SearchStore = Pick<
	ChatSearchStore,
	"restore" | "index" | "query" | "destroy"
>;

/** One index per page. The dialog can close and reopen while the worker is busy. */
export function createSearchPalette(
	documents: () => SearchDoc[],
	createStore: () => SearchStore = () => new ChatSearchStore(createSearchWorker)
) {
	const state = $state(emptyPalette());
	let store: SearchStore | undefined;
	let indexTimer: ReturnType<typeof setTimeout> | undefined;
	let queryTimer: ReturnType<typeof setTimeout> | undefined;
	let generation = 0;

	function getStore(): SearchStore {
		if (!store) {
			store = createStore();
			void store.restore();
		}
		return store;
	}

	async function search(text: string, request: number) {
		try {
			const hits = await getStore().query(text, 30);
			if (request !== generation) return;
			state.hits = groupHitsByChat(hits);
			state.cursor = 0;
		} catch {
			if (request === generation) state.hits = [];
		} finally {
			if (request === generation) state.busy = false;
		}
	}

	function query(text: string) {
		// Invalidate even on clear or close. The next dialog can have the same query.
		const request = ++generation;
		clearTimeout(queryTimer);
		state.query = text;
		state.busy = !!text.trim();
		if (!state.busy) {
			state.hits = [];
			return;
		}
		queryTimer = setTimeout(() => void search(text, request), 120);
	}

	async function index() {
		try {
			await getStore().index(documents());
			// A fast typist may have searched the previous snapshot.
			if (state.open && state.query.trim()) query(state.query);
		} catch {
			// Keep the last usable snapshot if a draft or the index is unavailable.
		}
	}

	function scheduleIndex() {
		clearTimeout(indexTimer);
		indexTimer = setTimeout(() => void index(), 500);
	}

	function close() {
		state.open = false;
		query("");
	}

	return {
		state,
		scheduleIndex,
		query,
		open() {
			state.open = true;
			state.cursor = 0;
			scheduleIndex();
		},
		close,
		hover: (cursor: number) => {
			state.cursor = cursor;
		},
		move: (delta: 1 | -1) => {
			if (state.hits.length)
				state.cursor = stepFindCursor(state.hits.length, state.cursor, delta);
		},
		destroy() {
			close();
			clearTimeout(indexTimer);
			store?.destroy();
		}
	};
}
