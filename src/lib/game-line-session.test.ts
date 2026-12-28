// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { emit } from "@tauri-apps/api/event";
import * as bridge from "./gameLine";
import * as secrets from "./secrets";
import * as reading from "./reading";
import { loadDraftAnnotations } from "./annotation-drafts-store";
import { createChatState } from "./chat";
import { createGameLineSession } from "./game-line-session";

vi.mock("@tauri-apps/api/event", () => ({ emit: vi.fn(async () => {}) }));

function setup() {
	const host = {
		chatState: createChatState(),
		mock: true,
		settings: { gameLine: false, annotationAnswersInPassageLang: false },
		lookup: vi.fn(async () => null),
		provider: async () => ({ id: "mock", chat: vi.fn(), stream: vi.fn() }),
		toast: vi.fn(),
		error: vi.fn(),
		persist: vi.fn()
	};
	return { host, session: createGameLineSession(host) };
}
afterEach(() => {
	vi.restoreAllMocks();
	vi.clearAllMocks();
	localStorage.clear();
});

it("keeps the newest capture on screen when an earlier translation arrives last", async () => {
	const { host, session } = setup();
	host.settings.gameLine = true;
	vi.spyOn(secrets, "tauriBackendAvailable").mockReturnValue(true);
	let finish!: (line: string) => void;
	const late = new Promise<string>((resolve) => {
		finish = resolve;
	});
	vi.spyOn(bridge, "translateGameLine")
		.mockReturnValueOnce(late)
		.mockResolvedValueOnce("new");
	const first = session.captured("古い");
	await session.captured("新しい");
	finish("old");
	await first;
	expect(emit).toHaveBeenCalledExactlyOnceWith(
		bridge.GAME_LINE_EVENT,
		expect.objectContaining({ line: "新しい", translation: "new" })
	);
});

it("preserves both notes and their source lines when answers complete in reverse order", async () => {
	const { session, host } = setup();
	const original = host.chatState.activeChatId;
	let finish!: (reply: reading.AnnotationReply) => void;
	const delayed = new Promise<reading.AnnotationReply>((resolve) => {
		finish = resolve;
	});
	vi.spyOn(reading, "annotationAnswer")
		.mockReturnValueOnce(delayed)
		.mockResolvedValueOnce({ answer: "second" });
	await session.captured("First line");
	const first = session.file({ quote: "First", comment: "why?" });
	await session.captured("Second line");
	await session.file({ quote: "Second", comment: "" });
	finish({ answer: "first" });
	await first;
	const game = host.chatState.chats.find((c) => c.game)!;
	const notes = loadDraftAnnotations(game.id);
	expect(host.chatState.activeChatId).toBe(original);
	expect(notes).toHaveLength(2);
	expect(notes).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				messageId: game.messages[0]!.id,
				quote: "First",
				answer: "first"
			}),
			expect.objectContaining({
				messageId: game.messages[1]!.id,
				quote: "Second",
				answer: "second"
			})
		])
	);
});

it("retains the selected quote and question if answering fails", async () => {
	const { session, host } = setup();
	vi.spyOn(reading, "annotationAnswer").mockRejectedValue(new Error("offline"));
	await session.file({ quote: "言葉", comment: " meaning " });
	const game = host.chatState.chats.find((c) => c.game)!;
	expect(loadDraftAnnotations(game.id)).toMatchObject([
		{ quote: "言葉", comment: "meaning" }
	]);
	expect(host.error).toHaveBeenCalledOnce();
});

it("restores the checkbox when the shell cannot open the overlay", async () => {
	const { session, host } = setup();
	host.settings.gameLine = true;
	vi.spyOn(bridge, "openGameLine").mockRejectedValue(new Error("no shell"));
	await session.toggle();
	expect(host.settings.gameLine).toBe(false);
	expect(host.persist).toHaveBeenCalledOnce();
	expect(host.error).toHaveBeenCalledOnce();
});
