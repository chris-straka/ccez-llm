import { expect, it, vi } from "vitest";
import { activeChat, selectChat } from "./chat";
import {
	askDemo,
	createDemo,
	lessons,
	scriptedProvider,
	stopDemo
} from "./demo-workspace";
import { demoCard } from "./demo-replies";

it("each suggested reply includes a word with a definition", async () => {
	for (const lesson of lessons) {
		for (const turn of [lesson.initial, ...lesson.suggestions]) {
			const result = await scriptedProvider(lesson).chat([
				{ role: "user", content: turn.question }
			]);
			expect(result.content).toContain(turn.french);
			expect(
				turn.french.split(/[^\p{L}]+/u).some((word) => !!demoCard(word))
			).toBe(true);
		}
	}
});

it("starting over cancels outstanding replies in both conversations", async () => {
	vi.useFakeTimers();
	try {
		const demo = createDemo();
		const replies = demo.sessions.map(({ id, lesson }) => {
			selectChat(demo.state, id);
			return askDemo(demo, lesson.suggestions[0].question);
		});
		await vi.advanceTimersByTimeAsync(180);
		expect(demo.state.sendingChatIds).toHaveLength(2);
		expect(activeChat(demo.state).messages.at(-1)?.content).toMatch(/^Ask /);
		stopDemo(demo.state);
		await vi.runAllTimersAsync();
		await Promise.all(replies);
		expect(demo.state.sendingChatIds).toHaveLength(0);
		expect(
			createDemo().state.chats.map((chat) => chat.messages.length)
		).toEqual([2, 2]);
	} finally {
		vi.useRealTimers();
	}
});
