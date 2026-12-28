// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { activeChat, createChatState } from "./chat";
import { ListenMode } from "./listen-mode.svelte";
import { handleListenShortcut } from "./listen-shortcuts";
import { startDrill } from "./listenChat";

afterEach(() => {
	vi.restoreAllMocks();
});

function setup() {
	const store = { getItem: () => null, setItem: () => {} };
	const state = createChatState(store);
	const chat = activeChat(state);
	const mode = new ListenMode({
		getChatState: () => state,
		backend: () => null,
		langName: () => "French",
		getChannels: () => [],
		setChannels: () => {},
		resolveProvider: () => Promise.resolve(null),
		toast: () => {},
		reveal: () => {},
		openUrl: () => Promise.resolve(),
		nativeGrader: () => null
	});
	const drill = () =>
		startDrill(
			state,
			chat.id,
			{
				videoId: "lesson",
				lang: "fr",
				title: "Test",
				channel: "",
				channelUrl: "",
				thumbnail: "",
				audio: "dub",
				clips: [{ i: 0, start: 0, end: 2, text: "Salut." }]
			},
			store
		);
	const context = {
		chat,
		hoveredIdx: -1,
		composerEmpty: true,
		blocked: false,
		ask: vi.fn()
	};
	function press(key: string, code: string, init: KeyboardEventInit = {}) {
		const event = new KeyboardEvent("keydown", {
			key,
			code,
			cancelable: true,
			...init
		});
		const handled = handleListenShortcut(event, mode, context);
		expect(event.defaultPrevented).toBe(handled);
		return handled;
	}
	return { mode, drill, press, context };
}

it("leaves ordinary chats alone and consults the waiting clip only for Space", () => {
	const { context, drill, press, mode } = setup();
	const peek = vi.spyOn(mode, "peek").mockReturnValue(true);
	const messages = vi.spyOn(context.chat.messages, "findLast");
	expect(press(" ", "Space")).toBe(false);
	expect(messages).not.toHaveBeenCalled();
	drill();
	const scan = vi.spyOn(context.chat.messages, "findLast");
	expect(press("b", "KeyB")).toBe(false);
	expect(scan).not.toHaveBeenCalled();
	expect(press(" ", "Space")).toBe(true);
	expect(scan).toHaveBeenCalledOnce();
	expect(peek).toHaveBeenCalledOnce();
});

it("targets clip zero for slow replay and restart", () => {
	const { mode, context, drill, press } = setup();
	drill();
	const toggle = vi.spyOn(mode, "toggle").mockImplementation(() => {});
	const restart = vi.spyOn(mode, "restart").mockImplementation(() => {});
	context.hoveredIdx = 0;
	press("ß", "KeyS", { altKey: true });
	press("r", "KeyR");
	expect(toggle).toHaveBeenCalledWith(0, true);
	expect(restart).toHaveBeenCalledWith(0);
});

it("yields repeated keys and blocked drills without opening the composer", () => {
	const { context, drill, press } = setup();
	drill();
	expect(press(" ", "Space", { shiftKey: true, repeat: true })).toBe(false);
	context.blocked = true;
	expect(press(" ", "Space", { shiftKey: true })).toBe(false);
	context.blocked = false;
	expect(press(" ", "Space", { shiftKey: true })).toBe(true);
	expect(context.ask).toHaveBeenCalledOnce();
});
