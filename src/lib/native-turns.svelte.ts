import { SvelteMap, SvelteSet, SvelteURL } from "svelte/reactivity";
import type { Attachment } from "./attachments";
import {
	beginNativeResend,
	beginNativeSend,
	hasReplyStarted,
	isSending,
	markReplyStarted,
	setLookupLabel,
	settleNativeSend,
	unmarkReplyStarted,
	type Chat,
	type ChatId,
	type ChatMsgId,
	type ChatState,
	type PendingPractice,
	type PasteFold
} from "./chat";
import type { AppSettings } from "./settings";
import { applyToolEvent, lookupLabel } from "./web-sources";
import {
	aliveNativeTurn,
	applyTurnFile,
	dismissNativeTurn,
	errorTurnFile,
	markTurnInterrupted,
	nativeHistoryInput,
	nativeRouteFor,
	ownedNativeTurnIds,
	pollNativeTurn,
	releaseNativeTurn,
	resumableKilledTurn,
	scanNativeTurns,
	seenNativeTurn,
	startNativeTurn,
	stopNativeTurn,
	type NativeHistoryInput,
	type NativeTurnConfig,
	type NativeTurnFile,
	type NativeTurnOwnership,
	type TurnDoneEvent,
	type TurnFetchEvent,
	type TurnId,
	type TurnTokenEvent
} from "./turns";

/** The page facts the native route decision reads per send. */
export interface NativeRouteFacts {
	androidUI: boolean;
	shell: boolean;
	mock: boolean;
	onDevice: boolean;
}

/** Tauri's `listen`, narrowed to what the turn events need. */
export type TurnListen = <T>(
	event: string,
	handler: (event: { payload: T }) => void
) => Promise<() => void>;

/** Page-owned collaborators the native turns call back into. */
export interface NativeTurnsDeps {
	getChatState: () => ChatState;
	getSettings: () => AppSettings;
	keysReady?: Promise<void>;
	restorePractice?: (
		saved: PendingPractice,
		text: string,
		previous: string,
		sameProvider: boolean
	) => { note: string; onAnswered: (reply: string) => void };
	routeFacts: () => NativeRouteFacts;
	/** System prompt for a resumed or resent turn on this chat. */
	systemFor: (chat: Chat | undefined) => string;
	isShell: () => boolean;
	isVisible: () => boolean;
	/** Snapshot before an append (see the page's stuckToBottom). */
	stuckToBottom: () => boolean;
	scrollAfterRender: () => void;
	/** The shared send tail (native completions). */
	afterSend: (chatId: ChatId) => void;
	/** Last-token stamp for the phase chip (shared with the TS engine). */
	markToken: (chatId: ChatId) => void;
	/** First-token haptic; `foreground` false stays silent. */
	buzzFirst: (foreground: boolean) => void;
	dismissReplyNotification: () => void;
}

/**
 * Native turns (Android shell): the runner streams a reply in Rust so
 * it survives the background. This owns the live-turn ownership maps,
 * the turn-event handlers, the send/resend/resume starts, and the
 * foreground/boot reconcile scan. Same shape as AnnotationDrafts: a
 * plain const holding the instance, never inside $state; the page
 * keeps the visibility and mount wiring.
 */
export class NativeTurns {
	private readonly deps: NativeTurnsDeps;

	/** Turn id → owning chat and the placeholder the runner fills.
	Survives nothing — a killed page rebuilds ownership from the turn
	files on boot instead. */
	readonly turns = new SvelteMap<
		TurnId,
		{
			chatId: ChatId;
			replyId: ChatMsgId;

			onAnswered?: ((reply: string) => void) | undefined;
		}
	>();
	/** Streamed text per turn (a retry recompute clears its own). */
	readonly texts = new SvelteMap<TurnId, string>();
	/** Chats with a native page fetch in flight: the Fetching chip reads
	this alongside the TypeScript provider's flag, so both engines drive
	one indicator. */
	readonly fetching = new SvelteSet<ChatId>();
	/** Chats with a native turn in flight: the Thinking chip and the
	submit gate read this — native turns never raise the TypeScript
	sending flag, so without it a backgrounded-then-revisited reply
	would show neither dots nor a dead send button. */
	readonly live = new SvelteSet<ChatId>();
	/** Shared ownership bundle for releaseNativeTurn: same map
	identity, so the deletes stay reactive. */
	private readonly own: NativeTurnOwnership = {
		turns: this.turns,
		texts: this.texts,
		fetching: this.fetching,
		live: this.live
	};

	/** The scan in flight (see reconcile). */
	/** Turns the user stopped this session: their files only dismiss.
	Rust can outlive the stop by a moment (still streaming, then
	"Reply stopped."), and neither may restart or fail the reply the
	user chose to keep. */
	private readonly stopped = new SvelteSet<TurnId>();
	private reconciling: Promise<void> | null = null;
	private rescan = false;
	/** Turns a done event is settling: a scan leaves them to it. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered.
	private readonly settling = new Set<TurnId>();
	/** Per turn, the frame that shows its streamed text (see onToken). */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- frame ids, never rendered.
	private readonly frames = new Map<TurnId, number>();

	constructor(deps: NativeTurnsDeps) {
		this.deps = deps;
	}

	private get state(): ChatState {
		return this.deps.getChatState();
	}

	private chatById(id: ChatId): Chat | undefined {
		return this.state.chats.find((c) => c.id === id);
	}

	// Keep provider identity, never credentials or query parameters.
	private routeId(config: NativeTurnConfig): string {
		try {
			const endpoint = new SvelteURL(config.baseUrl);
			return JSON.stringify([
				this.deps.getSettings().activeProviderId,
				endpoint.origin,
				config.savedModel
			]);
		} catch {
			return "";
		}
	}

	private recovered(chat: Chat, replyId: ChatMsgId) {
		const index = chat.messages.findIndex((m) => m.id === replyId);
		const saved = chat.messages[index]?.pendingPractice;
		const question = chat.messages[index - 1];
		if (!saved || question?.role !== "user" || saved.userId !== question.id)
			return;
		const previous = chat.messages[index - 2];
		try {
			const route = this.route(question.attachments ?? []);
			const same =
				!!route && !!saved.route && saved.route === this.routeId(route);
			return this.deps.restorePractice?.(
				saved,
				question.content,
				previous?.role === "assistant" ? previous.content : "",
				same
			);
		} catch {
			// Optional practice cannot block applying a completed reply.
			return;
		}
	}

	// Both the event and the boot scan consume the same persisted placeholder.
	// Capture its plan before applyTurnFile clears it with the final answer.
	private finish(file: NativeTurnFile, live?: (reply: string) => void) {
		const chat = this.chatById(file.chat_id);
		const completed = file.status === "done" && !!file.content.trim();
		const answer =
			completed && chat
				? (live ?? this.recovered(chat, file.message_id)?.onAnswered)
				: undefined;
		const outcome = applyTurnFile(this.state, file);
		if (outcome === "applied") {
			settleNativeSend(this.state, file.chat_id);
			answer?.(file.content);
		}
		return outcome;
	}

	/** Native route decision (network text turns). Returns the provider
	config for the native runner, or null when the TypeScript engine
	stays on (including keyless: the provider resolution raises
	missing-key with the draft intact, same as any TypeScript send). */
	route(outgoing: Attachment[]): NativeTurnConfig | null {
		return nativeRouteFor(
			this.deps.routeFacts(),
			outgoing,
			this.deps.getSettings()
		);
	}

	/** Start one native turn for an already-opened placeholder. */
	private async start(
		chatId: ChatId,
		replyId: ChatMsgId,
		config: NativeTurnConfig,
		system: string,
		history: NativeHistoryInput,
		onAnswered?: (reply: string) => void
	): Promise<void> {
		const turnId = crypto.randomUUID() as TurnId;
		this.turns.set(turnId, { chatId, replyId, onAnswered });
		this.texts.set(turnId, "");
		this.live.add(chatId);
		try {
			await startNativeTurn({
				turn_id: turnId,
				chat_id: chatId,
				message_id: replyId,
				baseUrl: config.baseUrl,
				apiKey: config.apiKey,
				model: config.requestModel,
				extraBody: config.extraBody,
				quickExtraBody: config.quickExtraBody,
				serverTools: config.serverTools,
				system,
				messages: history.messages,
				priorSummary: history.priorSummary,
				foldText: history.foldText,
				foldThrough: history.foldThrough
			});
		} catch {
			// The spawn itself failed: settle locally as a failed turn
			// so the existing Retry UI applies (same shape as any
			// provider error, never a wedged send).
			releaseNativeTurn(this.own, turnId, chatId);
			applyTurnFile(this.state, {
				turn_id: turnId,
				chat_id: chatId,
				message_id: replyId,
				status: "error",
				content: "",
				error: "Couldn't start the reply.",
				finished_at: Math.floor(Date.now() / 1000)
			});
			settleNativeSend(this.state, chatId);
			this.deps.afterSend(chatId);
		}
	}

	/** Fresh send: same preamble contract as the TypeScript path —
	baked text, kept attachments, folds — then the turn detaches and
	this returns. Tokens, fetch phase, retries, and completion land via
	the turn listeners. */
	async send(opts: {
		baked: string;
		kept: Attachment[];
		pasteFolds: PasteFold[];
		planned?: string | undefined;
		practice?: Omit<PendingPractice, "userId" | "route">;
		onAnswered?: ((reply: string) => void) | undefined;
		config: NativeTurnConfig;
		system: string;
	}): Promise<void> {
		// Before the append below (see stuckToBottom).
		const stuck = this.deps.stuckToBottom();
		const opened = beginNativeSend(this.state, opts.baked, {
			practice: opts.practice && {
				...opts.practice,
				route: this.routeId(opts.config)
			},
			attachments: opts.kept,
			pasteFolds: opts.pasteFolds
		});
		// A duplicate send racing in: the first one owns the chat.
		if (!opened) return;
		const history = nativeHistoryInput(
			this.chatById(opened.chatId),
			opened.replyId,
			opts.planned
		);
		if (stuck) this.deps.scrollAfterRender();
		await this.start(
			opened.chatId,
			opened.replyId,
			opts.config,
			opts.system,
			history,
			opts.onAnswered
		);
	}

	/** Resend (Retry after the failed reply was dismissed): the retried
	turn survives the background exactly like a fresh one.
	Non-user-last (or a racing send) no-ops, same as resendLast. */
	async resend(config: NativeTurnConfig): Promise<void> {
		// Before the append below (see stuckToBottom).
		const stuck = this.deps.stuckToBottom();
		const reopened = beginNativeResend(this.state);
		if (!reopened) return;
		const target = this.chatById(reopened.chatId);
		const history = nativeHistoryInput(target, reopened.replyId);
		if (stuck) this.deps.scrollAfterRender();
		await this.start(
			reopened.chatId,
			reopened.replyId,
			config,
			this.deps.systemFor(target),
			history
		);
	}

	/**
	 * Stop one chat's live turns: the runners settle each stopped turn,
	 * releasing its service claim so the shade notice dismisses with
	 * the chat instead of orphaning. Local ownership releases up front,
	 * so late completions find nothing and only dismiss their files.
	 * Best-effort per turn, never throws.
	 */
	async stopChat(chatId: ChatId): Promise<void> {
		const owned = ownedNativeTurnIds(this.turns, chatId);
		for (const turnId of owned) {
			this.stopped.add(turnId);
			const chat = this.chatById(chatId);
			const replyId = this.turns.get(turnId)?.replyId;
			if (chat)
				chat.messages = chat.messages.map((m) =>
					m.id === replyId && m.pendingPractice
						? { ...m, pendingPractice: undefined }
						: m
				);
			try {
				await stopNativeTurn(turnId);
			} catch {
				// Settling releases locally either way below.
			}
			this.flush(turnId);
			releaseNativeTurn(this.own, turnId, chatId);
		}
		if (owned.length > 0) settleNativeSend(this.state, chatId);
	}

	/** Subscribe the turn events (shell only). Suspension-safe by
	design — anything missed lands through the return/boot scan. The
	returned teardown is best-effort and never throws. */
	listen(listen: TurnListen): () => void {
		const offs: Array<() => void> = [];
		// A teardown can land before `listen` resolves: the late
		// subscription unlistens at once, or it outlives its owner
		// and every token appends twice (a re-run's listener too).
		let gone = false;
		if (this.deps.isShell()) {
			const add = (p: Promise<() => void>): void => {
				void p.then((off) => {
					if (!gone) {
						offs.push(off);
						return;
					}
					try {
						off();
					} catch {
						// Already unlistened; shutdown is best-effort.
					}
				});
			};
			add(listen<TurnTokenEvent>("turn-token", (e) => this.onToken(e.payload)));
			add(listen<TurnFetchEvent>("turn-fetch", (e) => this.onFetch(e.payload)));
			add(listen<TurnTokenEvent>("turn-retry", (e) => this.onRetry(e.payload)));
			add(
				listen<TurnDoneEvent>("turn-done", (e) => {
					void this.onDone(e.payload);
				})
			);
		}
		return () => {
			gone = true;
			for (const off of offs.splice(0)) {
				try {
					off();
				} catch {
					// Already unlistened; shutdown is best-effort.
				}
			}
		};
	}

	/** Show a turn's streamed text on its placeholder, wholesale (never
	mutated in place: same discipline as the TypeScript stream). */
	private show(turnId: TurnId): void {
		const owned = this.turns.get(turnId);
		const full = this.texts.get(turnId);
		if (!owned || full === undefined) return;
		const target = this.chatById(owned.chatId);
		if (!target) return;
		target.messages = target.messages.map((m) =>
			m.id === owned.replyId ? { ...m, content: full } : m
		);
	}

	/** A turn's text waiting for its frame shows now: before the turn is
	released, so a kept or failed reply has every token that came. */
	private flush(turnId: TurnId): void {
		const frame = this.frames.get(turnId);
		if (frame === undefined) return;
		this.frames.delete(turnId);
		cancelAnimationFrame(frame);
		this.show(turnId);
	}

	/** Live-token event: accumulate per turn and show it once a frame:
	each show renders the whole reply (markdown, sanitizer, bidi), so
	one per token grew with the square of a long answer (as the
	TypeScript stream does). No frames (tests, a hidden page): at once.
	Unknown turns (settled by a scan while suspended) are ignored. */
	onToken({ turn_id, token }: TurnTokenEvent): void {
		const owned = this.turns.get(turn_id);
		if (!owned) return;
		const target = this.chatById(owned.chatId);
		if (!target) return;
		const sofar = this.texts.get(turn_id);
		// Taken back mid-stream (see adopt): its start went with the old
		// page, so dots until the done event brings the whole reply.
		if (sofar === undefined) return;
		const full = sofar + token;
		this.texts.set(turn_id, full);
		this.deps.markToken(owned.chatId);
		if (!hasReplyStarted(this.state, owned.chatId)) {
			markReplyStarted(this.state, owned.chatId);
			// Foreground only: backgrounded, the reply-ready ping owns
			// the moment — a start rumble would buzz before the reply
			// has been received.
			this.deps.buzzFirst(
				this.state.activeChatId === owned.chatId && this.deps.isVisible()
			);
		}
		if (this.frames.has(turn_id)) return;
		if (
			typeof requestAnimationFrame !== "function" ||
			(typeof document !== "undefined" && document.visibilityState === "hidden")
		) {
			this.show(turn_id);
			return;
		}
		this.frames.set(
			turn_id,
			requestAnimationFrame(() => {
				this.frames.delete(turn_id);
				this.show(turn_id);
			})
		);
	}

	/** Fetch-phase event (see `fetching`). DeepSeek's web tools ride
	the same event with their `server_tool_event`: the status line names
	what it looks up, and the placeholder's sources fill in (the same
	steps the TypeScript engine keeps). */
	onFetch({ turn_id, phase, event }: TurnFetchEvent): void {
		const owned = this.turns.get(turn_id);
		if (!owned) return;
		if (phase === "start") this.fetching.add(owned.chatId);
		else this.fetching.delete(owned.chatId);
		if (event === undefined || event === null) return;
		const label = lookupLabel(event);
		if (label !== undefined) setLookupLabel(this.state, owned.chatId, label);
		const target = this.chatById(owned.chatId);
		if (!target) return;
		target.messages = target.messages.map((m) =>
			m.id === owned.replyId
				? { ...m, webCalls: applyToolEvent(m.webCalls, event) }
				: m
		);
	}

	/** Retry event: the runner recomputes from scratch, so the
	accumulator (and its placeholder) clears — the final content still
	heals everything at completion. */
	onRetry({ turn_id }: TurnTokenEvent): void {
		const owned = this.turns.get(turn_id);
		if (!owned) return;
		this.texts.set(turn_id, "");
		this.flush(turn_id);
		// A cleared reply goes back to thinking dots — for transport
		// retries and tool-round retracts alike (same wire event).
		unmarkReplyStarted(this.state, owned.chatId);
		setLookupLabel(this.state, owned.chatId, null);
		const target = this.chatById(owned.chatId);
		if (!target) return;
		// The recompute looks things up again: its sources start over.
		target.messages = target.messages.map((m) =>
			m.id === owned.replyId ? { ...m, content: "", webCalls: [] } : m
		);
	}

	/** Completion event: poll the file, render, settle, and run the
	shared tail — but only while the turn still owns its chat. A scan
	that settled first releases ownership, so a late event only
	dismisses the file instead of double-rendering. */
	async onDone({ turn_id }: TurnDoneEvent): Promise<void> {
		const owned = this.turns.get(turn_id);
		if (!owned) {
			// A completion can beat adoption on boot. Let the scan read the
			// file before anyone dismisses it, including during key hydration.
			if (
				!this.stopped.has(turn_id) &&
				!this.settling.has(turn_id) &&
				this.state.chats.some((c) => c.messages.at(-1)?.pendingPractice)
			) {
				await this.reconcile();
				return;
			}
			try {
				await dismissNativeTurn(turn_id);
			} catch {
				// Already gone: scans dismiss what they settle.
			}
			return;
		}
		this.flush(turn_id);
		releaseNativeTurn(this.own, turn_id, owned.chatId);
		this.settling.add(turn_id);
		try {
			let file: NativeTurnFile;
			try {
				file = await pollNativeTurn(turn_id);
			} catch {
				file = errorTurnFile(turn_id, owned.chatId, owned.replyId);
			}
			const outcome = this.finish(file, owned.onAnswered);
			if (outcome !== "applied") settleNativeSend(this.state, owned.chatId);
			// A visible page marks the turn seen, which stands down the
			// runner's background ping; backgrounded pages never call it.
			// Either way a ping for a reply rendering in front of the user
			// is always wrong (grace-expiry races), so it dies here too.
			if (this.deps.isVisible()) {
				try {
					await seenNativeTurn(turn_id);
				} catch {
					// A stray ping beats a lost reply.
				}
				this.deps.dismissReplyNotification();
			}
			try {
				await dismissNativeTurn(turn_id);
			} catch {
				// Scans dismiss what they settle; late events find nothing.
			}
			if (outcome === "applied") this.deps.afterSend(owned.chatId);
		} finally {
			this.settling.delete(turn_id);
		}
	}

	/** A streaming file read again right before a scan acts on it: the
	scan's copy can be stale (a done event settled the turn while the
	scan waited on another file), and a streaming file alone can't tell
	a dead process's turn from one still running under a rebuilt
	WebView. "live" while its runner still runs, "gone" once something
	settled and dismissed it, else the file as it is now. */
	private async recheck(
		file: NativeTurnFile
	): Promise<NativeTurnFile | "live" | "gone"> {
		// The runner first: one that ends between the two asks has
		// already written its finished file.
		let alive = false;
		try {
			alive = await aliveNativeTurn(file.turn_id);
		} catch {
			// Can't say: read as dead, the file decides.
		}
		if (alive) return "live";
		try {
			return await pollNativeTurn(file.turn_id);
		} catch {
			return "gone";
		}
	}

	/** Take back a turn still running that this page didn't start (a
	WebView rebuilt while the process lived): its done event then
	renders here, and Stop reaches it. Its text so far went with the
	old page, so it shows dots until done (see onToken). */
	private adopt(file: NativeTurnFile): void {
		this.turns.set(file.turn_id, {
			chatId: file.chat_id,
			replyId: file.message_id
		});
		this.live.add(file.chat_id);
		const state = this.state;
		if (!state.sendingChatIds.includes(file.chat_id)) {
			state.sendingChatIds = [...state.sendingChatIds, file.chat_id];
			state.sending = true;
		}
	}

	/** Restart a turn whose process died mid-flight: the request the
	provider API never held gets re-sent onto its own placeholder, so
	the user returns to thinking dots and a completed reply — never
	Retry. Strict shape (clean assistant placeholder still last,
	chat idle, key resolves), otherwise false and the caller falls
	back to interrupted. A resumed-then-killed turn resumes again on
	the next return; each restart owns a fresh turn id, so nothing
	loops inside one session. */
	private async resumeKilled(file: NativeTurnFile): Promise<boolean> {
		if (!resumableKilledTurn(this.state, file)) return false;
		const target = this.chatById(file.chat_id);
		const last = target?.messages[target.messages.length - 1];
		const prev = target?.messages[(target?.messages.length ?? 0) - 2];
		if (!target || !last || !prev || prev.role !== "user") return false;
		// Same route as a manual Retry (last user message's own
		// attachments decide images); a missing key keeps the draft
		// instead of erroring.
		const config = this.route(prev.attachments ?? []);
		if (!config) return false;
		const saved = last.pendingPractice;
		if (
			saved &&
			(saved.userId !== prev.id ||
				!saved.route ||
				saved.route !== this.routeId(config))
		)
			return false;
		const practice = this.recovered(target, last.id);
		const history = nativeHistoryInput(target, last.id, practice?.note);
		const state = this.state;
		state.sendingChatIds = [...state.sendingChatIds, target.id];
		state.sending = true;
		if (this.deps.stuckToBottom()) this.deps.scrollAfterRender();
		await this.start(
			target.id,
			last.id,
			config,
			this.deps.systemFor(
				saved
					? {
							...target,
							replyLang: saved.replyLang,
							correction: saved.correction
						}
					: target
			),
			history,
			practice?.onAnswered
		);
		return true;
	}

	/** Foreground-return and boot reconciliation: every turn file the
	live listeners don't own gets rendered (finished), resumed
	(streaming with no live owner — a dead process — restarts, so the
	user returns to dots, never Retry), or dismissed (placeholder
	gone). Resume can fail (no key, chat busy): only then does the
	interrupted copy apply. Tail effects run only for chats that were
	actually waiting, so a boot scan never thumps for old news.
	Scans never overlap: a second one would see the first's resume as
	a busy chat and stamp its live placeholder interrupted. A call
	during a scan queues one rescan after it instead. */
	reconcile(): Promise<void> {
		if (!this.deps.isShell()) return Promise.resolve();
		if (this.reconciling) {
			this.rescan = true;
			return this.reconciling;
		}
		this.reconciling = (async () => {
			try {
				if (this.deps.keysReady) await this.deps.keysReady;
				do {
					this.rescan = false;
					await this.scanOnce();
				} while (this.rescan);
			} finally {
				this.reconciling = null;
			}
		})();
		return this.reconciling;
	}

	private async scanOnce(): Promise<void> {
		let files: NativeTurnFile[];
		try {
			files = await scanNativeTurns();
		} catch {
			return;
		}
		for (const scanned of files) {
			let file = scanned;
			// Live turns stream through their listeners; the scan only
			// covers what suspension (or death) took off the event path.
			if (file.status === "streaming" && this.turns.has(file.turn_id)) {
				continue;
			}
			if (this.settling.has(file.turn_id)) continue;
			if (this.stopped.has(file.turn_id)) {
				// A streaming file stays until Rust settles it; the
				// settled one goes.
				if (file.status !== "streaming") {
					this.stopped.delete(file.turn_id);
					try {
						await dismissNativeTurn(file.turn_id);
					} catch {
						// Already gone.
					}
				}
				continue;
			}
			if (file.status === "streaming") {
				const now = await this.recheck(file);
				if (now === "gone") continue;
				if (now === "live") {
					this.adopt(file);
					continue;
				}
				file = now;
			}
			const owned = this.turns.get(file.turn_id);
			this.flush(file.turn_id);
			releaseNativeTurn(this.own, file.turn_id, file.chat_id);
			const wasLive = isSending(this.state, file.chat_id);
			if (file.status === "streaming") {
				// A dead process never strands the user on Retry: the
				// turn restarts onto its own placeholder (dots again),
				// and a late completion heals everything. Only a
				// resume the page cannot rebuild falls back to
				// interrupted.
				if (await this.resumeKilled(file)) {
					// Ownership moved to the new turn; the stale file
					// still dismisses below.
				} else if (markTurnInterrupted(this.state, file)) {
					settleNativeSend(this.state, file.chat_id);
					if (wasLive) this.deps.afterSend(file.chat_id);
				}
			} else {
				if (this.finish(file, owned?.onAnswered) === "applied") {
					if (wasLive) this.deps.afterSend(file.chat_id);
				}
			}
			try {
				await dismissNativeTurn(file.turn_id);
			} catch {
				// A done event settling the same file first already did.
			}
		}
	}
}
