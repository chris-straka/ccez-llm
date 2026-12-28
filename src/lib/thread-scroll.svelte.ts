import { flushSync, tick, untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import type { ChatId } from "./chat";
import {
	emptyViewport,
	pickScrollAnchor,
	stickAfterScroll,
	type ScrollAnchor
} from "./viewport";
import { nearBottom, STICK_PX } from "./scrollkeys";
import { createScrollShortcuts } from "./scroll-shortcuts";
import { createScrollMotion } from "./scroll-motion";
import {
	CHAT_SCROLL_KEY,
	chatScrollLanding,
	markFor,
	parseChatScrolls,
	serializeChatScrolls,
	type ChatScrollMark
} from "./chat-scroll";

/**
 * One viewport is shared across chats. Keep live scroll state separate
 * from saved positions so a hover preview cannot overwrite the reader's
 * location. The route supplies the current DOM element and chat ids.
 */
export function createThreadScroll(env: {
	readonly box: HTMLElement | undefined;
	readonly activeId: ChatId;
	readonly chatIds: readonly ChatId[];
	readonly previewing: boolean;
	readonly fontScale: number;
}) {
	const viewport = $state(emptyViewport());
	const keys = createScrollMotion(viewport, env);

	/**
	 * Filed scroll marks, one per chat (see chat-scroll.ts): switching
	 * back or reloading lands where you left. Persisted on scroll rest,
	 * switches, and page hide. Previews never file: mid-peek the box
	 * shows another chat.
	 */
	const chatScrolls = new SvelteMap<ChatId, ChatScrollMark>();
	/** File the active chat's scroll mark (see chatScrolls). */
	function saveChatScroll(): void {
		if (env.previewing || !env.box) return;
		chatScrolls.set(
			env.activeId,
			markFor({
				stuck: viewport.stick,
				scrollTop: env.box.scrollTop,
				scrollHeight: env.box.scrollHeight,
				clientHeight: env.box.clientHeight,
				anchor: viewport.anchor ?? readScrollAnchor(env.box)
			})
		);
	}
	function persistChatScrolls(): void {
		try {
			localStorage.setItem(CHAT_SCROLL_KEY, serializeChatScrolls(chatScrolls));
		} catch {
			// Storage full or unavailable: marks still hold in memory.
		}
	}

	function onScroll(onRest: () => void): void {
		if (env.box) noteStick(env.box);
		saveChatScroll();
		env.box?.classList.add("scrolling");
		window.clearTimeout(viewport.idleTimer);
		viewport.idleTimer = window.setTimeout(() => {
			env.box?.classList.remove("scrolling");
			onRest();
			persistChatScrolls();
		}, 120);
	}
	function forget(id: ChatId): void {
		chatScrolls.delete(id);
		persistChatScrolls();
	}
	function endPreview(): void {
		if (!chatScrolls.has(env.activeId) || !env.box) return;
		flushSync();
		if (!env.previewing) landChatScroll(env.activeId);
	}

	// Every chat switch lands the box: chats with a filed mark (see
	// saveChatScroll) return where you left, and chats never opened or
	// left at the bottom land at the bottom (streaming ones then follow
	// the reply). Search-hit jumps register their own scroll after
	// this, so they still win. Runs inside the switch mutation
	// (flushed first): a frame callback lands too late — the
	// transition swaps content after it.
	function restoreChatScroll(id: ChatId): void {
		persistChatScrolls();
		flushSync();
		if (env.activeId !== id) return;
		landChatScroll(id);
	}
	/**
	 * Put the box where chat `id` was left and re-derive the stick and
	 * reading anchor from that mark, never from the chat shown before:
	 * a stick flag carried over from a chat left at its bottom would let
	 * the next resize (a reply rendering, the keyboard, a reflow) yank
	 * this one to its bottom. The anchor then holds the spot while late
	 * layout (fonts, markdown, a reload's first paints) settles.
	 */
	function landChatScroll(id: ChatId): void {
		const box = env.box;
		if (!box) return;
		const land = chatScrollLanding(chatScrolls.get(id));
		// Instant: the column eases programmatic jumps, and a smooth
		// restore retargets (or dies) across the switch transition.
		if (land.kind === "bottom") {
			viewport.stick = true;
			viewport.anchor = null;
			box.scrollTo({ top: box.scrollHeight, behavior: "instant" });
		} else {
			viewport.stick = false;
			viewport.anchor = land.anchor;
			box.scrollTo({ top: land.top, behavior: "instant" });
			holdScrollOnResize();
		}
		viewport.lastTop = box.scrollTop;
	}

	/**
	 * Held finger freezes auto-scroll: cancel the in-flight smooth
	 * scroll in place; stream growth queues nothing mid-hold.
	 */
	function freezeScroll(): void {
		viewport.holding = true;
		const box = env.box;
		if (box) box.scrollTo({ top: box.scrollTop, behavior: "instant" });
	}
	/**
	 * Finger up: stay exactly where held (re-derive stick from the
	 * real position, so a later stream can't yank from stale state).
	 */
	function releaseScroll(): void {
		viewport.holding = false;
		if (env.box) viewport.stick = nearBottom(env.box);
	}
	/**
	 * Stickiness by intent (see stickAfterScroll), plus the reading
	 * anchor an unpinned reader keeps across re-renders.
	 */
	function noteStick(box: HTMLElement): void {
		const top = box.scrollTop;
		viewport.stick = stickAfterScroll({
			stick: viewport.stick,
			top,
			lastTop: viewport.lastTop,
			gap: box.scrollHeight - top - box.clientHeight,
			slop: STICK_PX
		});
		viewport.lastTop = top;
		if (viewport.stick) {
			viewport.anchor = null;
		} else {
			viewport.anchor = readScrollAnchor(box);
		}
	}
	function readScrollAnchor(box: HTMLElement): ScrollAnchor | null {
		const boxTop = box.getBoundingClientRect().top;
		const rects: Array<{ id: string; top: number; bottom: number }> = [];
		for (const el of box.querySelectorAll<HTMLElement>('article[id^="msg-"]')) {
			const r = el.getBoundingClientRect();
			rects.push({ id: el.id, top: r.top, bottom: r.bottom });
			if (r.bottom > boxTop) break;
		}
		return pickScrollAnchor(rects, boxTop);
	}
	/**
	 * Content resized (a reply finishing, its action row, readings,
	 * audio, annotations): a pinned view stays at the bottom, an unpinned
	 * reader stays on the line they were reading. Never anything else.
	 */
	function holdScrollOnResize(): void {
		const box = env.box;
		if (!box || viewport.holding) return;
		if (viewport.stick) {
			if (box.scrollHeight - box.scrollTop - box.clientHeight > 1)
				box.scrollTo({ top: box.scrollHeight, behavior: "instant" });
			return;
		}
		const anchor = viewport.anchor;
		if (!anchor) return;
		const el = document.getElementById(anchor.id);
		if (!el || !box.contains(el)) return;
		const delta =
			el.getBoundingClientRect().top -
			box.getBoundingClientRect().top -
			anchor.offset;
		if (Math.abs(delta) > 0.5) {
			box.scrollTop += delta;
			viewport.lastTop = box.scrollTop;
		}
	}

	function observeMessages() {
		const box = env.box;
		if (!box || typeof ResizeObserver === "undefined") return;
		// One hold per frame, outside the observer callback: scrolling
		// inside it re-sizes lazily laid-out rows and loops the observer.
		let frame = 0;
		const ro = new ResizeObserver(() => {
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				holdScrollOnResize();
			});
		});
		for (const el of box.querySelectorAll('article[id^="msg-"]'))
			ro.observe(el);
		return () => {
			ro.disconnect();
			if (frame) cancelAnimationFrame(frame);
		};
	}
	/**
	 * Boot: read the filed marks and land the opening chat on its own
	 * (a reload comes back where it was left). Hiding the page files the
	 * open chat's mark: Android may kill a backgrounded WebView without
	 * another event.
	 */
	let chatScrollBooted = false;

	function watchPage(flushSettingsSave: () => void) {
		const box = env.box;
		if (!box) return;
		if (!chatScrollBooted) {
			chatScrollBooted = true;
			untrack(() => {
				let raw: string | null = null;
				try {
					raw = localStorage.getItem(CHAT_SCROLL_KEY);
				} catch {
					// Unavailable storage boots with no marks.
				}
				const ids = env.chatIds;
				for (const [id, mark] of parseChatScrolls(raw, ids))
					chatScrolls.set(id as ChatId, mark);
			});
			void tick().then(() => landChatScroll(env.activeId));
		}
		const hide = (): void => {
			saveChatScroll();
			persistChatScrolls();
			flushSettingsSave();
		};
		const onVisibility = (): void => {
			if (document.visibilityState === "hidden") hide();
		};
		window.addEventListener("pagehide", hide);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			window.removeEventListener("pagehide", hide);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}
	function scrollToBottom() {
		viewport.stick = true;
		// Resisted at submit: a held finger means stay, not scroll.
		if (viewport.holding) return;
		env.box?.scrollTo({ top: env.box.scrollHeight, behavior: "smooth" });
	}
	/**
	 * Scroll after just-appended content renders: measuring in the same
	 * tick reads the pre-append height and strands the new message below
	 * the viewport (the send landed short on phones). tick() flushes the
	 * append first, so the scroll sees the message — and the thinking
	 * placeholder appended with it.
	 */
	function scrollAfterRender(): void {
		void tick().then(() => scrollToBottom());
	}
	/**
	 * Live stuck-to-bottom read (send paths): true only while the box
	 * sits within stick slop of its own bottom. The stick flag can't
	 * answer this — it can go stale across appends. Measure before
	 * appending, while the height still reflects the old messages.
	 */
	function stuckToBottom(): boolean {
		return env.box ? nearBottom(env.box) : false;
	}
	/**
	 * Stream-follow: while a reply streams into the visible chat, stay
	 * pinned to the newest token — but only while stuck. Instant, never
	 * queued behind the submit smooth-scroll.
	 */

	function followStream(len: number): void {
		if (len <= viewport.lastStreamLen) {
			viewport.lastStreamLen = len;
			return;
		}
		viewport.lastStreamLen = len;
		const box = env.box;
		if (viewport.stick && !viewport.holding && box)
			box.scrollTo({ top: box.scrollHeight, behavior: "instant" });
	}
	/**
	 * Mirror the stick flag onto the scroller for specs: e2e pins
	 * unpin-on-annotate against this (geometry can't — a one-line
	 * wrap plus the one-token effect lag plus the completion slop
	 * make scroll deltas unassertable). Change-guarded, so steady
	 * scrolling writes nothing.
	 */

	function reflectStick(): void {
		const box = env.box;
		if (!box) return;
		const want = viewport.stick ? "true" : "false";
		if (box.dataset.stick !== want) box.dataset.stick = want;
	}

	return {
		get holding() {
			return viewport.holding;
		},
		get stuck() {
			return viewport.stick;
		},
		unpin() {
			viewport.stick = false;
		},
		keys,
		handleKey: createScrollShortcuts(keys, env),
		onScroll,
		endPreview,
		forget,
		observeMessages,
		watchPage,
		followStream,
		reflectStick,
		freeze: freezeScroll,
		release: releaseScroll,
		save: saveChatScroll,
		restore: restoreChatScroll,
		atBottom: stuckToBottom,
		afterRender: scrollAfterRender,
		maintainPosition: holdScrollOnResize,
		destroy() {
			window.clearTimeout(viewport.idleTimer);
			keys.stop();
		}
	};
}
