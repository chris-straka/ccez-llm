import type { Chat } from "./chat";
import { consumeEvent, isPromptEditorTarget } from "./events";
import { listenKeyAction } from "./listen";
import type { ListenMode } from "./listen-mode.svelte";
import { openClip } from "./listenChat";

/** Language menus and the reader get first refusal. A drill that passes
 * the key leaves it available for typing, annotations and chat shortcuts. */
export function handleListenShortcut(
	event: KeyboardEvent,
	mode: ListenMode,
	context: {
		chat: Chat;
		hoveredIdx: number;
		composerEmpty: boolean;
		blocked: boolean;
		ask: () => void;
	}
): boolean {
	const { chat, hoveredIdx, composerEmpty, blocked } = context;
	const inDrill = !!chat.listen && !blocked;
	const channel = mode.open ? mode.hoveredChannel : null;
	if (event.repeat || (!inDrill && !channel)) return false;

	const inComposer = isPromptEditorTarget(event.target);
	const hoveredClip = chat.messages[hoveredIdx]?.clip;
	// Only Space steps the waiting clip. Finding it can walk the whole thread.
	const waiting =
		inDrill && event.code === "Space" ? openClip(chat)?.clip : undefined;
	const action = listenKeyAction({
		key: event.key,
		code: event.code,
		alt: event.altKey,
		meta: event.metaKey,
		ctrl: event.ctrlKey,
		shift: event.shiftKey,
		inDrill,
		overChannel: !!channel,
		composerEmpty,
		inComposer,
		inOtherField:
			!inComposer &&
			event.target instanceof HTMLElement &&
			(event.target.isContentEditable ||
				event.target instanceof HTMLInputElement ||
				event.target instanceof HTMLTextAreaElement),
		hovered: hoveredIdx >= 0,
		hoveredClip: hoveredClip !== undefined,
		selection: window.getSelection()?.isCollapsed === false,
		playing: mode.playing !== null,
		overPlayer: mode.hoveredPlayer !== null,
		waiting: !!waiting,
		revealed: waiting?.peeked === true
	});
	if (action === "pass") return false;
	consumeEvent(event);
	switch (action) {
		case "fold-channel":
			if (channel) mode.toggleFold(channel);
			break;
		case "reveal":
			mode.submit(null);
			break;
		case "peek":
			mode.peek();
			break;
		case "stop":
			mode.pause();
			break;
		case "play":
			if (mode.hoveredPlayer !== null) mode.playPause(mode.hoveredPlayer);
			else mode.replay(false);
			break;
		case "slow":
			if (hoveredClip) mode.toggle(hoveredClip.i, true);
			else mode.replay(true);
			break;
		case "restart":
			mode.restart(hoveredClip?.i);
			break;
		case "ask":
			context.ask();
			break;
	}
	return true;
}
