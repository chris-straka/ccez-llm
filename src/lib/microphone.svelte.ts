import { startNativeDictation } from "./nativeDictate";
import { tauriBackendAvailable } from "./secrets";
import { dictateOnce, micUnavailableMessage } from "./voice";

type Target = "composer" | "note" | "conversation";
interface MicrophoneOptions {
	language: () => string;
	dismiss: () => void;
	error: (message: string) => void;
}

const recognizers = {
	native: startNativeDictation,
	web: dictateOnce,
	shell: tauriBackendAvailable
};

/** Native dictation is a single device-wide session. Serialize pending starts
 * so that a late stop from a dismissed note cannot stop a newer session. */
export function createMicrophone(
	env: MicrophoneOptions,
	recognizer = recognizers
) {
	let active = $state<Target | null>(null);
	let session: { target: Target; halt?: () => void } | null = null;
	let starting: Promise<void> | undefined;

	function stop(target?: Target) {
		if (!session || (target && target !== session.target)) return;
		const previous = session;
		session = null;
		active = null;
		previous.halt?.();
	}

	function start(
		target: Target,
		result: (text: string) => void,
		failed?: () => void
	) {
		stop();
		env.dismiss();
		const run: NonNullable<typeof session> = { target };
		session = run;
		const previous = starting;
		function done(text: string) {
			if (session !== run) return;
			stop();
			result(text);
		}
		function fail(message: string) {
			if (session !== run) return;
			stop();
			env.error(message);
			failed?.();
		}
		async function begin() {
			if (previous) await previous;
			if (session !== run) return;
			const lang = env.language();
			const outcome = await recognizer
				.native(lang, { onFinal: done, onError: fail })
				.catch(() => ({ kind: "fallback" }) as const);
			if (outcome.kind === "error") {
				fail(outcome.message);
				return;
			}
			// A final transcript can arrive before the bridge returns its handle.
			if (session !== run) {
				if (outcome.kind === "started") outcome.stop();
				return;
			}
			const halt =
				outcome.kind === "started"
					? outcome.stop
					: recognizer.web(lang, done, fail);
			if (!halt) {
				fail(micUnavailableMessage(recognizer.shell()));
				return;
			}
			if (session !== run) {
				halt();
				return;
			}
			active = target;
			run.halt = halt;
		}
		const opening = begin();
		starting = opening;
		void opening.finally(() => {
			if (starting === opening) starting = undefined;
		});
	}

	function toggle(target: "note" | "composer", result: (text: string) => void) {
		if (session?.target === target) stop();
		else start(target, result);
	}

	return {
		get active() {
			return active;
		},
		start,
		toggle,
		stop
	};
}
