/** A notice is only a reason to pull. Never substitute its token for /words' cursor. */
export function watchWordChanges(
	server: string,
	send: typeof fetch,
	refresh: () => Promise<boolean>
): () => void {
	let after = "";
	let backoff = 1000;
	let stopped = false;
	let request: AbortController;
	let timer: ReturnType<typeof setTimeout>;

	async function wait() {
		request = new AbortController();
		// Words holds a request for up to 20 seconds.
		timer = setTimeout(() => request.abort(), 26_000);
		let delay = 250;
		try {
			const res = await send(`${server}/words/changes?after=${after}`, {
				cache: "no-store",
				redirect: "error",
				signal: request.signal
			});
			// Older servers still sync on start, focus, reconnect and edits.
			if (res.status === 404 || res.status === 405 || res.status === 501)
				return;
			if (!res.ok) throw new Error("No change feed");
			const { token } = (await res.json()) as { token?: unknown };
			request.signal.throwIfAborted();
			clearTimeout(timer);
			if (typeof token !== "string" || !/^[0-9a-f]{24}$/.test(token))
				throw new Error("Invalid revision");
			// Include the first notice to cover edits during the initial sync.
			// Retry the same revision if the pull failed after the notice.
			if (token !== after) {
				if (!(await refresh())) throw new Error("Sync unavailable");
				after = token;
			}
			backoff = 1000;
		} catch {
			delay = backoff;
			backoff = Math.min(backoff * 2, 60_000);
		} finally {
			clearTimeout(timer);
		}
		if (!stopped) timer = setTimeout(() => void wait(), delay);
	}

	void wait();
	return () => {
		stopped = true;
		clearTimeout(timer);
		request.abort();
	};
}
