import type { ChatMsgId } from "./chat";
import { messageActionsTapAllowed } from "./chrome";
import { closestFromTarget } from "./events";
import type { AppSettings } from "./settings";

interface ActionRowHost {
	readonly android: boolean;
	readonly settings: Pick<
		AppSettings,
		"showMessageButtons" | "hideMessages" | "hideButtons"
	>;
	folded(id: ChatMsgId): boolean;
	unfold(id: ChatMsgId): void;
	keepOpen(id: ChatMsgId): boolean;
	busy(id: ChatMsgId): boolean;
	remeasure(): void;
}

/** One message at a time can reveal hidden controls. Holds suspend the
 * timeout, and a second tap on a word can extend the current reveal. */
export function createActionRow(host: ActionRowHost) {
	let openId = $state<ChatMsgId | null>(null);
	let timer: ReturnType<typeof setTimeout> | null = null;
	let frame: number | null = null;

	function pause() {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	}

	function close() {
		pause();
		if (frame !== null) cancelAnimationFrame(frame);
		frame = null;
		openId = null;
	}

	function arm(id: ChatMsgId) {
		pause();
		timer = setTimeout(() => {
			timer = null;
			// Keep the stop button and reading progress reachable until
			// the next idle check after the work finishes.
			if (host.busy(id)) arm(id);
			else close();
		}, 3000);
	}

	function toggle(id: ChatMsgId, target: EventTarget | null) {
		const { android, settings } = host;
		if (
			!messageActionsTapAllowed(
				android,
				settings.showMessageButtons,
				settings.hideMessages,
				settings.hideButtons
			)
		)
			return;
		if (
			closestFromTarget(target, "button, a, input, textarea, select, summary")
		)
			return;

		// On phones a folded message hides its own unfold button.
		if (android && host.folded(id)) {
			close();
			host.unfold(id);
			return;
		}
		if (openId === id) {
			if (host.keepOpen(id)) arm(id);
			else close();
			return;
		}
		close();
		openId = id;
		// Let the keyboard and viewport settle before measuring the prompt.
		frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => {
				frame = null;
				host.remeasure();
			});
		});
		arm(id);
	}

	return {
		get openId() {
			return openId;
		},
		toggle,
		hold(id: ChatMsgId) {
			if (openId === id) pause();
		},
		release(id: ChatMsgId) {
			if (openId === id) arm(id);
		},
		close
	};
}

export type ActionRow = ReturnType<typeof createActionRow>;
