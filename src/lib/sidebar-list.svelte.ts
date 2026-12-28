import { tick } from "svelte";
import {
	clampChatIndex,
	renameChat,
	type Chat,
	type ChatId,
	type ChatState
} from "./chat";
import { resolveSidebarSpaceEnter } from "./scrollkeys";
import { keyFacts, sidebarListAction, sidebarSpeakTarget } from "./keybindings";
import {
	closestFromTarget,
	isFieldTarget,
	isChatRowTarget,
	isSidebarTarget
} from "./events";
import { chatTitle, filterSidebarChats } from "./sidebar";

/** Keyboard focus and pointer picks address the filtered rows. Navigate
 * by ID because rendering the list can reorder or remove a row. */
export function createSidebarList(
	chatState: ChatState,
	env: {
		readonly open: boolean;
		navigate: (id: ChatId) => void;
		drop: (id: ChatId) => void;
		enter: () => void;
	}
) {
	let cursorIndex = -1;
	let search = $state("");
	let searchEl = $state<HTMLInputElement>();
	function visibleChats() {
		return filterSidebarChats(chatState.chats, search);
	}
	function focusSearch() {
		searchEl?.focus();
	}
	function mark(id: ChatId) {
		cursorIndex = visibleChats().findIndex((c) => c.id === id);
	}
	/**
	 * The chat the list's keys act on: the focused row when focus sits
	 * on one (Tab and clicks move focus without the cursor), else the
	 * cursor. `cursorIndex` indexes the visible (filtered) rows, never the
	 * full list. Syncs the cursor to what it returns.
	 */
	function cursorChat(target: EventTarget | null): Chat | null {
		const visible = visibleChats();
		const row = closestFromTarget(target, "aside ul li button.side-chat");
		const id = row instanceof HTMLElement ? row.dataset["chatId"] : undefined;
		const byRow = id ? visible.findIndex((c) => c.id === id) : -1;
		const at = byRow >= 0 ? byRow : clampChatIndex(cursorIndex, visible.length);
		if (at === null) return null;
		cursorIndex = at;
		return visible[at] ?? null;
	}

	function focusRow(index: number): void {
		const items = [
			...document.querySelectorAll<HTMLElement>("aside ul li button.side-chat")
		];
		const clamped = clampChatIndex(index, items.length);
		if (clamped === null) return;
		cursorIndex = clamped;
		const el = items[cursorIndex];
		if (!el) return;
		el.focus();
		el.scrollIntoView({ block: "nearest", behavior: "smooth" });
	}

	/**
	 * Opening lands keyboard users on the current chat (renders async),
	 * so j/k starts there instead of the top. Falls back to the top
	 * row when a search filter hides the active chat.
	 */
	function focusActive(): void {
		const at = visibleChats().findIndex((c) => c.id === chatState.activeChatId);
		requestAnimationFrame(() => focusRow(at < 0 ? 0 : at));
	}

	function drop(id: ChatId) {
		const at = cursorIndex;
		env.drop(id);
		cursorIndex = clampChatIndex(at, visibleChats().length) ?? -1;
		requestAnimationFrame(() => focusRow(cursorIndex));
	}
	function handleKey(event: KeyboardEvent): boolean {
		const row = isChatRowTarget(event.target);
		const action = sidebarListAction({
			...keyFacts(event),
			listOpen: env.open,
			inSidebar: isSidebarTarget(event.target),
			inField: isFieldTarget(event.target),
			inChatRow: row
		});
		if (!action) return false;
		event.preventDefault();
		if (action === "walk-down" || action === "walk-up") {
			const chats = visibleChats();
			let from = chats.findIndex((c) => c.id === chatState.activeChatId);
			if (cursorIndex >= 0 || row) {
				cursorChat(event.target);
				from = cursorIndex;
			}
			focusRow(from + (action === "walk-down" ? 1 : -1));
			const landed =
				chats[Math.min(Math.max(cursorIndex, 0), chats.length - 1)];
			if (landed) env.navigate(landed.id);
		} else if (action === "enter") {
			// Bare Space without a selected row returns to the current chat.
			if (
				row ||
				resolveSidebarSpaceEnter(cursorIndex, visibleChats().length).kind ===
					"enter"
			) {
				const item = cursorChat(event.target);
				if (item) env.navigate(item.id);
			}
			env.enter();
		} else {
			const item = cursorChat(event.target);
			if (item) drop(item.id);
		}
		return true;
	}
	function speakingRow(event: KeyboardEvent, preview: ChatId | null) {
		const id = sidebarSpeakTarget({
			...keyFacts(event),
			listOpen: env.open,
			inField: isFieldTarget(event.target),
			hoveredRowId: preview,
			walkedRowId: isSidebarTarget(event.target) ? chatState.activeChatId : null
		});
		return id === null
			? null
			: (chatState.chats.find((c) => c.id === id) ?? null);
	}
	let renamingChatId = $state<ChatId | null>(null);
	let renameDraft = $state("");
	let renameEl: HTMLInputElement | undefined = $state();
	function startRename(item: Chat): void {
		renamingChatId = item.id;
		renameDraft =
			item.title ?? (item.messages.length > 0 ? chatTitle(item) : "");
		void tick().then(() => {
			if (renamingChatId !== item.id) return;
			renameEl?.focus();
			renameEl?.select();
		});
	}
	function commitRename(): void {
		const id = renamingChatId;
		if (id === null) return;
		renamingChatId = null;
		const target = chatState.chats.find((c) => c.id === id);
		if (!target) return;
		// An untouched automatic title stays automatic (the model may
		// still name the chat); anything else is the user's name.
		if (!target.title && renameDraft.trim() === chatTitle(target)) return;
		renameChat(chatState, id, renameDraft);
	}
	function cancelRename(): void {
		renamingChatId = null;
	}

	return {
		visible: visibleChats,
		mark,
		focusActive,
		drop,
		handleKey,
		speakingRow,
		focusSearch,
		clearSearch() {
			search = "";
			focusSearch();
		},
		get search() {
			return search;
		},
		set search(v: string) {
			search = v;
		},
		get searchEl() {
			return searchEl;
		},
		set searchEl(el: HTMLInputElement | undefined) {
			searchEl = el;
		},
		get renaming() {
			return renamingChatId;
		},
		get renameDraft() {
			return renameDraft;
		},
		set renameDraft(v: string) {
			renameDraft = v;
		},
		get renameEl() {
			return renameEl;
		},
		set renameEl(el: HTMLInputElement | undefined) {
			renameEl = el;
		},
		startRename,
		commitRename,
		cancelRename
	};
}
