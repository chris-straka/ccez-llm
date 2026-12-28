/** Shell listeners return their unsubscribe function asynchronously. If the
 * page has already closed, release it as soon as registration resolves.
 * A window that is itself shutting down may reject the unsubscribe. */
export function releaseOnAbort(
	signal: AbortSignal,
	release: (() => void | Promise<void>) | null
): void {
	if (!release) return;
	const stop = () => {
		try {
			void Promise.resolve(release()).catch(() => {});
		} catch {
			// The bridge can disappear before its listeners.
		}
	};
	if (signal.aborted) stop();
	else signal.addEventListener("abort", stop, { once: true });
}
