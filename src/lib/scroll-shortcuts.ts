import {
	consumeEvent,
	isEditableTarget,
	isFieldTarget,
	isFindBarTarget,
	isInteractiveTarget,
	isScrollEnterOwnedTarget,
	isSpaceInteractiveTarget
} from "./events";
import {
	keyFacts,
	modalScrollAction,
	scrollEnterAction,
	scrollModeAction,
	unselectedScrollAction,
	type KeyEventFacts
} from "./keybindings";
import {
	SCROLLKEY_LINE_PX,
	SCROLLKEY_SKIP_PX,
	ggArmed,
	halfPageDy,
	keyFocusesEmptyPrompt,
	scaleScrollPx,
	scrollHoldVelocity,
	unselectedScrollIntent
} from "./scrollkeys";
import type { createScrollMotion } from "./scroll-motion";

interface ScrollContext {
	inEditor: boolean;
	inSidebar: boolean;
	inScrollMode: boolean;
	scrollFromPrompt: boolean;
	phone: boolean;
	shortcutsOpen: boolean;
	sheetOpen: boolean;
	settingsOpen: boolean;
	settingsEl: HTMLElement | undefined;
	searchOpen: boolean;
	inspectOpen: boolean;
	findOpen: boolean;
	selectedIndex: number;
	hoveredIndex: number;
	visibleCount: number;
	newestIndex: number;
}

// The thread cursor owns focus and selection. All scrolling, including key repeats,
// belongs to the viewport that received the first press.
export type ScrollDestination =
	| "enter-scroll"
	| "enter-edit"
	| "exit-scroll"
	| { index: number; pulse: boolean }
	| null;

function scrollOverlay(
	event: KeyboardEvent,
	facts: KeyEventFacts,
	context: ScrollContext,
	editable: boolean
): boolean {
	const action = modalScrollAction({
		...facts,
		boxOpen: context.shortcutsOpen || context.sheetOpen || context.settingsOpen,
		searchOpen: context.searchOpen,
		inspectOpen: context.inspectOpen,
		inEditor: context.inEditor,
		androidUI: context.phone,
		inEditable: editable
	});
	if (!action) return false;
	const box =
		document.querySelector<HTMLElement>(".modal-veil .modal") ??
		(context.settingsOpen ? context.settingsEl : null);
	if (!box) return false;
	const half = box.clientHeight / 2;
	const dy = {
		"line-down": SCROLLKEY_LINE_PX,
		"line-up": -SCROLLKEY_LINE_PX,
		"half-down": half,
		"half-up": -half
	}[action];
	consumeEvent(event);
	box.scrollBy({ top: dy, behavior: "smooth" });
	return true;
}

export function createScrollShortcuts(
	motion: ReturnType<typeof createScrollMotion>,
	env: { readonly box: HTMLElement | undefined; readonly fontScale: number }
) {
	let lastGAt = 0;

	function halfPage(direction: 1 | -1): void {
		if (env.box) motion.by(halfPageDy(env.box.clientHeight, direction));
	}

	// The frame loop owns repeat events until keyup. A tap lands the
	// remaining part of the requested distance, scaled with the text.
	function glide(event: KeyboardEvent, pixels: number): void {
		if (!env.box) return;
		const velocity = scrollHoldVelocity(event.key);
		const dy = scaleScrollPx(pixels, env.fontScale);
		if (velocity === null) motion.by(dy);
		else if (!event.repeat)
			motion.start(event.key, scaleScrollPx(velocity, env.fontScale), dy);
	}

	function unselected(
		event: KeyboardEvent,
		facts: KeyEventFacts,
		context: ScrollContext,
		editable: boolean
	): ScrollDestination {
		const modalOpen =
			context.shortcutsOpen || context.searchOpen || context.inspectOpen;
		const typing = editable || context.inSidebar;
		const action = unselectedScrollAction({
			...facts,
			scrollable: true,
			modalOpen,
			typing,
			findOpen: context.findOpen,
			emptyPromptSpace: keyFocusesEmptyPrompt({
				...facts,
				messageCount: context.visibleCount,
				inInteractive: isSpaceInteractiveTarget(event.target)
			}),
			hasScrollBox: env.box !== undefined
		});
		if (action) {
			event.preventDefault();
			lastGAt = 0;
			if (action === "empty-enter") return "enter-edit";
			halfPage(action === "half-jump-up" ? -1 : 1);
			return null;
		}
		if (modalOpen || typing || facts.metaKey || facts.ctrlKey || facts.altKey)
			return null;
		const now = Date.now();
		const intent = unselectedScrollIntent(event.key, ggArmed(lastGAt, now));
		lastGAt = intent?.kind === "gg-prefix" ? now : 0;
		if (!intent) return null;
		if (intent.kind === "hovered-edge" && context.hoveredIndex < 0) return null;
		event.preventDefault();
		if (intent.kind === "line") glide(event, intent.dy);
		else if (intent.kind === "skip")
			glide(event, intent.dir * SCROLLKEY_SKIP_PX);
		else if (intent.kind === "half-page") halfPage(intent.dir);
		else if (intent.kind === "top") motion.top();
		else if (intent.kind === "bottom") motion.bottom();
		else if (intent.kind === "hovered-edge")
			motion.edge(context.hoveredIndex, intent.edge);
		return null;
	}

	function selected(
		event: KeyboardEvent,
		facts: KeyEventFacts,
		context: ScrollContext
	): ScrollDestination {
		const now = Date.now();
		const action = scrollModeAction({
			...facts,
			phoneUI: context.phone,
			inScrollMode: context.inScrollMode,
			inEditor: context.inEditor,
			inFind: isFindBarTarget(event.target),
			inField: isFieldTarget(event.target),
			inInteractive: isInteractiveTarget(event.target),
			gArmed: ggArmed(lastGAt, now),
			atNewest: context.selectedIndex >= context.newestIndex,
			scrollFromPrompt: context.scrollFromPrompt
		});
		if (!action) return null;
		// A lone g in message navigation arms the second press without
		// swallowing the first. Free scrolling consumes both presses.
		if (action === "arm-g") {
			lastGAt = now;
			return null;
		}
		event.preventDefault();
		lastGAt = 0;
		if (action === "step-down")
			return { index: context.selectedIndex + 1, pulse: false };
		if (action === "step-up")
			return { index: Math.max(0, context.selectedIndex - 1), pulse: false };
		if (action === "go-top") return { index: 0, pulse: true };
		if (action === "go-bottom")
			return { index: context.newestIndex, pulse: true };
		if (action === "enter-edit") return "enter-edit";
		if (action === "scroll-toggle")
			return context.scrollFromPrompt ? "enter-edit" : "exit-scroll";
		if (action === "half-jump-up" || action === "half-jump-down")
			halfPage(action === "half-jump-up" ? -1 : 1);
		else
			glide(
				event,
				action === "skip-up" ? -SCROLLKEY_SKIP_PX : SCROLLKEY_SKIP_PX
			);
		return null;
	}

	return function handle(
		event: KeyboardEvent,
		context: ScrollContext
	): ScrollDestination {
		const facts = keyFacts(event);
		if (
			scrollEnterAction({
				...facts,
				inScrollMode: context.inScrollMode,
				inEditor: context.inEditor,
				androidUI: context.phone,
				shortcutsOpen: context.shortcutsOpen,
				searchOpen: context.searchOpen,
				inspectOpen: context.inspectOpen,
				inOwnedTarget: isScrollEnterOwnedTarget(event.target)
			})
		) {
			event.preventDefault();
			return "enter-scroll";
		}
		const editable = isEditableTarget(event.target);
		if (scrollOverlay(event, facts, context, editable)) return null;
		if (context.inEditor) return null;
		if (context.inScrollMode) return selected(event, facts, context);
		if (context.phone) return null;
		return unselected(event, facts, context, editable);
	};
}
