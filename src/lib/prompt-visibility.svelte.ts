import { tick } from "svelte";
import { isPromptIdle, PROMPT_PRESS_GRACE_MS, promptParkedFor } from "./chrome";
import {
	closestFromTarget,
	isClickControlTarget,
	isMathTarget,
	isPromptTarget,
	isComposerSurfaceTarget,
	isTapOverlayTarget
} from "./events";
import {
	idleTapAction,
	shouldHideForAlways,
	shouldParkForNews,
	shouldIdleHide
} from "./idle";
import { PROMPT_IDLE_ALWAYS, type AppSettings } from "./settings";

/**
 * The prompt can hide on its own or temporarily move behind a drawer.
 * Keep those states separate so closing a drawer restores the prior state.
 * Only initiallyIdle is a snapshot. Getters keep the other inputs current.
 */
export function createPromptVisibility(env: {
	initiallyIdle: boolean;
	readonly settings: Pick<AppSettings, "sidebarCollapsed" | "promptIdleSec">;
	readonly settingsOpen: boolean;
	readonly phone: boolean;
	readonly ios: boolean;
	readonly newsOpen: boolean;
	readonly hasText: boolean;
	readonly messageCount: number;
	focusFloor: (event: MouseEvent) => void;
}) {
	let promptIdle = $state(env.initiallyIdle);
	let lastInputAt = $state(Date.now());
	// WebKit can blur to nowhere while a composer button is being pressed.
	let promptPressAt = 0;

	function restorePrompt(): void {
		stampInput();
		promptIdle = false;
	}
	function stampInput(): void {
		lastInputAt = Date.now();
	}
	function promptParked(): boolean {
		// Phones never park for drawers: the chats list and settings
		// are overlays above the composer (z 55+ over 30), so hiding
		// it under them only slid the thread and flickered the card.
		// Only a real idle timeout parks. Desktop keeps drawer parking.
		return promptParkedFor(
			env.phone,
			promptIdle,
			env.settingsOpen,
			env.settings.sidebarCollapsed
		);
	}
	/**
	 * Always-hide park: hide unless focus is (or is heading) inside
	 * the composer, with the same empty-chat guard as the timed path.
	 * Takes the focus destination explicitly because during focusout
	 * the active element is already gone (relatedTarget reads where
	 * focus is heading; null when it leaves the window).
	 */
	function hideForAlways(next: EventTarget | null): void {
		// Phones never park: no summon gesture exists there, so a
		// parked composer strands with no way back.
		if (env.phone) return;
		if (
			shouldParkForNews({
				newsOpen: env.newsOpen,
				phone: env.phone,
				inPrompt: isPromptTarget(next),
				hasText: env.hasText
			})
		) {
			promptIdle = true;
			return;
		}
		if (
			!shouldHideForAlways({
				alwaysMode: env.settings.promptIdleSec === PROMPT_IDLE_ALWAYS,
				inPrompt: isPromptTarget(next),
				emptyChat: env.messageCount === 0
			})
		)
			return;
		promptIdle = true;
	}

	// Reinstall on a timeout or platform change. All other reads belong
	// to the handlers, so typing never resets the current gesture.
	function listen(): () => void {
		const setting = env.settings.promptIdleSec;
		const idleSec = env.phone ? 0 : setting;
		// A render between pointerdown and click can replace the original
		// control. Its click still belongs to that control.
		let press: {
			x: number;
			y: number;
			control: boolean;
			visible: boolean;
			selection: boolean;
		} | null = null;
		const onIdleDown = (event: PointerEvent): void => {
			if (event.button !== 0) {
				press = null;
				return;
			}
			const target = event.target instanceof Element ? event.target : null;
			const onComposer = isComposerSurfaceTarget(target);
			promptPressAt = onComposer ? Date.now() : 0;
			// After a WebKit button press there may be no focused element
			// left to blur. The next outside press still hides the prompt.
			if (
				!onComposer &&
				env.settings.promptIdleSec === PROMPT_IDLE_ALWAYS &&
				!promptIdle &&
				!isPromptTarget(document.activeElement)
			) {
				hideForAlways(target);
			}
			press = {
				x: event.clientX,
				y: event.clientY,
				visible: !promptParked(),
				selection: (window.getSelection()?.toString() ?? "") !== "",
				control: isClickControlTarget(target)
			};
		};
		const onIdleClick = (event: MouseEvent): void => {
			const target = event.target instanceof Element ? event.target : null;
			if (!promptIdle) {
				if (target?.closest(".prompt")) env.focusFloor(event);
				return;
			}
			// Only iOS restores a hidden prompt on tap. Desktop uses the
			// keyboard so text selection never summons the composer.
			if (!env.phone || !env.ios || event.button !== 0) return;
			const down = press;
			press = null;
			const tap = idleTapAction({
				downControl: down?.control ?? false,
				downVisible: down?.visible ?? false,
				downHadSel: down?.selection ?? false,
				traveled:
					down !== null &&
					Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6,
				inMath: isMathTarget(target),
				inClickControl: isClickControlTarget(target),
				inOverlay: isTapOverlayTarget(target)
			});
			if (tap === null) return;
			restorePrompt();
			// An overlay keeps focus. Otherwise wait for Svelte to reveal
			// the composer before placing the caret.
			if (tap !== "summon-quiet") void tick().then(() => env.focusFloor(event));
		};
		const onFocusInIdle = (event: FocusEvent): void => {
			if (env.settings.promptIdleSec !== PROMPT_IDLE_ALWAYS && !env.newsOpen)
				return;
			if (!closestFromTarget(event.target, ".prompt .ta-input")) return;
			restorePrompt();
		};
		const onFocusOutIdle = (event: FocusEvent): void => {
			// WebKit can report a null destination before a composer
			// button receives its click. Hiding now would swallow the click.
			const target = event.target;
			const next: EventTarget | null = event.relatedTarget ?? null;
			if (
				(next === null || next === document.body) &&
				Date.now() - promptPressAt < PROMPT_PRESS_GRACE_MS
			) {
				return;
			}
			// Chromium fires focusout during DOM removal. Wait until the
			// update finishes so we can distinguish removal from a real blur.
			queueMicrotask(() => {
				if (target instanceof Element) {
					if (!document.contains(target)) return;
					if (target.closest("[inert]")) return;
				}
				hideForAlways(next);
			});
		};
		window.addEventListener("pointermove", stampInput, { passive: true });
		window.addEventListener("focusin", onFocusInIdle);
		window.addEventListener("focusout", onFocusOutIdle);
		window.addEventListener("pointerdown", stampInput, { passive: true });
		window.addEventListener("pointerdown", onIdleDown, { passive: true });
		window.addEventListener("keydown", stampInput);
		window.addEventListener("wheel", stampInput, { passive: true });
		window.addEventListener("touchstart", stampInput, { passive: true });
		window.addEventListener("click", onIdleClick);
		const timer = window.setInterval(() => {
			if (!isPromptIdle(lastInputAt, Date.now(), idleSec)) return;
			if (
				!shouldIdleHide({
					emptyChat: env.messageCount === 0,
					alreadyIdle: promptIdle
				})
			)
				return;
			promptIdle = true;
		}, 500);
		return () => {
			window.removeEventListener("pointermove", stampInput);
			window.removeEventListener("focusin", onFocusInIdle);
			window.removeEventListener("focusout", onFocusOutIdle);
			window.removeEventListener("pointerdown", stampInput);
			window.removeEventListener("pointerdown", onIdleDown);
			window.removeEventListener("keydown", stampInput);
			window.removeEventListener("wheel", stampInput);
			window.removeEventListener("touchstart", stampInput);
			window.removeEventListener("click", onIdleClick);
			window.clearInterval(timer);
		};
	}
	// Late-loaded messages obey always-hide. An empty chat must always
	// have its composer, except while previewing a different thread.
	function syncChat(previewing: boolean): void {
		const empty = env.messageCount === 0;
		if (!previewing && empty) {
			promptIdle = false;
			return;
		}
		hideForAlways(document.activeElement);
	}
	return {
		get lastInputAt() {
			return lastInputAt;
		},
		get idle() {
			return promptIdle;
		},
		get parked() {
			return promptParked();
		},
		listen,
		syncChat,
		restore: restorePrompt,
		park() {
			promptIdle = true;
		},
		// A phone migration should not count as user activity.
		reveal() {
			promptIdle = false;
		}
	};
}
