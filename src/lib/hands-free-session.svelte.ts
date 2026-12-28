import { SvelteMap } from "svelte/reactivity";
import type { ChatId, ChatMsg } from "./chat";
import {
	handsFreeNext,
	type HandsFreeEvent,
	type HandsFreePhase
} from "./handsFree";
import type { createMicrophone } from "./microphone.svelte";

interface Conversation {
	readonly chatId: ChatId;
	readonly locked: boolean;
	mic: Pick<ReturnType<typeof createMicrophone>, "start" | "stop">;
	submit: (text: string, claim: () => boolean) => Promise<boolean>;
	abort: (chatId: ChatId) => Promise<unknown>;
	read: (
		msg: ChatMsg,
		done: () => void,
		failed: () => void
	) => Promise<boolean>;
	stopVoice: () => void;
	error: (message: string) => void;
}

/** Execute the hands-free machine's effects. A launch becomes an owned
 * turn only when its provider is ready and the composer can be cleared. */
export function createHandsFreeSession(env: Conversation) {
	let phase = $state<HandsFreePhase>("idle");
	let generation = 0;
	let origin: ChatId | null = null;
	// A stopped stream can finish while a new session is already running.
	const owned = new SvelteMap<ChatId, number>();

	function dispatch(event: HandsFreeEvent, reply?: ChatMsg) {
		const next = handsFreeNext(phase, event);
		phase = next.phase;
		for (const effect of next.effects) {
			switch (effect) {
				case "startListening":
					env.mic.start(
						"conversation",
						(text) => {
							if (env.locked) dispatch({ type: "failed" });
							else dispatch({ type: "utterance", text });
						},
						() => dispatch({ type: "failed" })
					);
					break;
				case "stopListening":
					env.mic.stop("conversation");
					break;
				case "send":
					if (event.type === "utterance") void send(event.text);
					break;
				case "readback":
					if (reply) void read(reply);
					break;
				case "stopAll":
					stopAll();
					break;
			}
		}
	}

	async function send(text: string) {
		const turn = ++generation;
		const id = env.chatId;
		const accepted = await env.submit(text, () => {
			if (turn !== generation || env.chatId !== id) return false;
			origin = id;
			owned.set(id, turn);
			return true;
		});
		if (!accepted && turn === generation) dispatch({ type: "sendBlocked" });
	}

	/** Consume only the matching chat's completion. An interrupted reply
	 * must stay quiet even if regular automatic readback is enabled. */
	function complete(id: ChatId, reply: ChatMsg | undefined): boolean {
		const turn = owned.get(id);
		if (turn === undefined) return false;
		owned.delete(id);
		if (turn !== generation) return true;
		origin = null;
		if (reply?.role === "assistant" && !reply.error && reply.content.trim())
			dispatch({ type: "replyDone" }, reply);
		else dispatch({ type: "failed" });
		return true;
	}

	async function read(reply: ChatMsg) {
		const turn = generation;
		const fail = () => {
			if (turn !== generation || phase !== "speaking") return;
			env.error("No voice for this language.");
			dispatch({ type: "failed" });
		};
		const started = await env.read(
			reply,
			() => {
				if (turn === generation) dispatch({ type: "speakDone" });
			},
			fail
		);
		if (!started) fail();
	}

	function stopAll() {
		const stopped = generation++;
		env.mic.stop("conversation");
		env.stopVoice();
		const id = origin;
		origin = null;
		if (id) {
			// Native cancellation may finish without a completion event.
			void env.abort(id).finally(() => {
				if (owned.get(id) === stopped) owned.delete(id);
			});
		}
	}

	function toggle() {
		dispatch({ type: "toggle" });
	}
	function stop() {
		if (phase !== "idle") toggle();
	}

	return {
		get phase() {
			return phase;
		},
		toggle,
		stop,
		complete
	};
}
