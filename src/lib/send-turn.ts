import { spliceSendText, type Attachment } from "./attachments";
import {
	activeChat,
	dismissFailedAssistant,
	isSending,
	resendLast,
	sendMessage,
	type ChatId,
	type ChatState
} from "./chat";
import { mergeFolds, sendPasteFolds, type PasteSpan } from "./editorPaste";
import { learnGrammar } from "./grammarPractice";
import { learnInterest, questionInterest } from "./grammarInterests";
import type { NativeTurns } from "./native-turns.svelte";
import {
	isOnDeviceProvider,
	onDeviceNotReadyCopy,
	onDeviceStatus
} from "./ondevice/bridge";
import type { NativeTurnConfig } from "./turns";
import type { ProviderKeys } from "./provider-keys.svelte";
import type { ChatProvider } from "./providers/types";
import { replySystemPrompt } from "./replyPrompt";
import { activeThinkingId, type AppSettings } from "./settings";
import { planPractice, type PracticeSelection } from "./weakSpots";

interface TurnContext {
	readonly state: ChatState;
	readonly settings: AppSettings;
	mock: boolean;
	keys: Pick<ProviderKeys, "resolve" | "resolveActive" | "missing">;
	native: Pick<NativeTurns, "route" | "send" | "resend" | "live" | "fetching">;
	viewport: { atBottom: () => boolean; afterRender: () => void };
	firstToken: (origin: ChatId) => void;
	markToken: (origin: ChatId) => void;
}

export type TurnRequest =
	| { kind: "retry" }
	| {
			kind: "send";
			text: string;
			pastes: PasteSpan[];
			attachments: Attachment[];
			/** Clear the composer only if it still holds this draft. */
			commit: () => boolean;
	  };

type TurnResult =
	| { kind: "blocked"; message?: string }
	| { kind: "detached" }
	| { kind: "finished"; origin: ChatId };

/** Practice follows the language, correction mode and provider at send time.
 * A restored native turn can reuse the original selection after a restart. */
export function replyPractice(
	language: string | null,
	text: string,
	previous: string,
	correcting: boolean,
	grader: ChatProvider | null,
	mock: boolean,
	saved?: PracticeSelection
) {
	const practiced = planPractice(language, text, previous, saved);
	return {
		note: practiced.note,
		selection: practiced.selection,
		onAnswered: (reply: string) => {
			void practiced.answered?.(mock ? null : grader, reply);
			if (!grader) return;
			void learnGrammar(grader, language, text, correcting ? reply : "");
			if (!mock)
				learnInterest(
					grader,
					questionInterest(language, text, reply, previous)
				);
		}
	};
}

/** Both engines append to the active chat synchronously. Between a submit
 * and that append, provider resolution can yield to another submit, a
 * chat switch, or an edit. Recheck ownership before consuming the draft. */
export async function sendTurn(
	env: TurnContext,
	request: TurnRequest
): Promise<TurnResult> {
	const { state, native, keys } = env;
	const origin = activeChat(state);
	const last = origin.messages.at(-1);
	const providerId = env.settings.activeProviderId;
	const blocked = { kind: "blocked" } as const;
	const current = () =>
		state.activeChatId === origin.id &&
		env.settings.activeProviderId === providerId &&
		origin.messages.at(-1)?.id === last?.id &&
		!isSending(state, origin.id) &&
		!native.live.has(origin.id) &&
		!native.fetching.has(origin.id);

	const failed =
		request.kind === "retry" && last?.role === "assistant" && !!last.error;
	const question = failed ? origin.messages.at(-2) : last;
	if (!current() || (request.kind === "retry" && question?.role !== "user"))
		return blocked;
	const attachments =
		request.kind === "send"
			? request.attachments
			: (question?.attachments ?? []);
	// Native text turns carry their own credentials. Images stay on the
	// multimodal TypeScript route, including when retrying a failed turn.
	const config = native.route(attachments);
	let route:
		| { kind: "native"; config: NativeTurnConfig }
		| { kind: "stream"; provider: ChatProvider };
	if (config) route = { kind: "native", config };
	else {
		if (isOnDeviceProvider(providerId)) {
			const status = await onDeviceStatus();
			if (!current()) return blocked;
			if (status.state !== "ready")
				return { kind: "blocked", message: onDeviceNotReadyCopy(status) };
		}
		const provider = await keys.resolveActive();
		if (!current()) return blocked;
		if (!provider) {
			keys.missing = true;
			return blocked;
		}
		route = { kind: "stream", provider };
	}
	keys.missing = false;
	// Preserve the partial response until a provider can take the retry.
	if (failed) dismissFailedAssistant(state);

	const system = replySystemPrompt(env.settings, origin.replyLang, origin);
	const stream = {
		thinking: activeThinkingId(env.settings),
		onFirstToken: () => env.firstToken(origin.id),
		onToken: () => env.markToken(origin.id)
	};
	if (request.kind === "retry") {
		if (route.kind === "native") {
			await native.resend(route.config);
			return { kind: "detached" };
		}
		await resendLast(state, route.provider, system, stream);
		return { kind: "finished", origin: origin.id };
	}

	const { text, folds } = sendPasteFolds(request.text, request.pastes);
	const { stored, kept, pastedFolds } = spliceSendText(text, attachments);
	const pasteFolds = mergeFolds(folds, pastedFolds);
	if ((!stored.trim() && !kept.length) || !request.commit()) return blocked;

	// Only fresh writing counts toward the learner's practice history.
	const grader =
		attachments.length || pasteFolds.length
			? null
			: route.kind === "native"
				? keys.resolve()
				: route.provider;
	const practiced = replyPractice(
		origin.replyLang,
		stored,
		last?.role === "assistant" ? last.content : "",
		origin.correction,
		grader,
		env.mock
	);
	if (route.kind === "native") {
		await native.send({
			baked: stored,
			kept,
			pasteFolds,
			config: route.config,
			system,
			planned: practiced.note,
			onAnswered: practiced.onAnswered,
			practice: {
				selection: practiced.selection,
				replyLang: origin.replyLang,
				correction: origin.correction,
				grade: !!grader
			}
		});
		return { kind: "detached" };
	}
	// Read stickiness immediately before append, then follow the first render
	// without waiting for the provider to finish streaming.
	const stuck = env.viewport.atBottom();
	const sending = sendMessage(state, route.provider, system, stored, {
		...stream,
		attachments: kept,
		pasteFolds,
		planned: practiced.note,
		onAnswered: practiced.onAnswered
	});
	if (stuck) env.viewport.afterRender();
	await sending;
	return { kind: "finished", origin: origin.id };
}
