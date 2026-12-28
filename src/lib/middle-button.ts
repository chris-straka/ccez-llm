import type { ChatMsgId } from "./chat";
import { middleDragGesture } from "./events";

export interface MiddleActions {
	messageAt(index: number): ChatMsgId | undefined;
	fold(id: ChatMsgId): void;
	step(direction: 1 | -1): void;
	shortcuts(): void;
}

/** The middle button toggles shortcuts unless the press has already
 * folded a message, switched chats or gone to the browser tab strip. */
export function watchMiddleButton(signal: AbortSignal, actions: MiddleActions) {
	let press: { x: number; y: number; id: ChatMsgId } | null = null;
	let dragged = false;

	window.addEventListener(
		"mousedown",
		(event) => {
			press = null;
			dragged = false;
			const target = event.target;
			if (event.button !== 1 || !(target instanceof Element)) return;
			if (
				target.closest(
					"button, a, input, textarea, select, summary, [contenteditable], .prompt, aside, .modal"
				)
			)
				return;
			const article = target.closest('article[id^="msg-"]');
			if (!article) return;
			const id = actions.messageAt(Number(article.id.slice(4)));
			if (id) press = { x: event.clientX, y: event.clientY, id };
		},
		{ capture: true, signal }
	);
	window.addEventListener(
		"mousemove",
		(event) => {
			if (!press || (event.buttons & 4) === 0) return;
			const gesture = middleDragGesture(
				event.clientX - press.x,
				event.clientY - press.y
			);
			if (!gesture) return;
			const { id } = press;
			press = null;
			dragged = true;
			if (gesture === "fold-message") actions.fold(id);
			else actions.step(gesture === "older-chat" ? -1 : 1);
		},
		{ passive: true, signal }
	);
	window.addEventListener(
		"mouseup",
		(event) => {
			if (event.button === 1) press = null;
		},
		{ signal }
	);
	window.addEventListener(
		"auxclick",
		(event) => {
			if (event.button !== 1) return;
			// The tab may already be gone by the time its click bubbles.
			if (
				event
					.composedPath()
					.some((el) => el instanceof Element && el.matches("aside.browser"))
			)
				return;
			if (dragged) {
				dragged = false;
				return;
			}
			event.preventDefault();
			actions.shortcuts();
		},
		{ signal }
	);
}
