/**
 * File Handling launch intake: OS-opened files into composer/attachments.
 *
 * Split out of `intake.ts`: `consumeLaunchFiles` routes
 * `launchQueue` handles with everything injected (unit-tested in
 * node), and `splitLaunchFiles` sends markdown to the composer and
 * the rest to attachments.
 */
/** A FileSystemFileHandle narrowed to the one method we call. */
export interface LaunchFileHandleLike {
	getFile(): Promise<File>;
}

/** launchQueue consumer params narrowed to the files we read. */
export interface LaunchParamsLike {
	files: LaunchFileHandleLike[];
}

/** launchQueue narrowed to the one method we call. */
export interface LaunchQueueLike {
	setConsumer(callback: (params: LaunchParamsLike) => void): void;
}

/**
 * Route File Handling launches into `onFiles`. Returns false (and
 * calls nothing) where launchQueue is missing. Unreadable handles
 * are skipped; an empty launch never calls back.
 */
export function consumeLaunchFiles(
	queue: LaunchQueueLike | null | undefined,
	onFiles: (files: File[]) => void | Promise<void>,
	signal?: AbortSignal
): boolean {
	if (signal?.aborted || !queue || typeof queue.setConsumer !== "function")
		return false;
	let deliver: typeof onFiles | undefined = onFiles;
	// LaunchQueue has no unsubscribe. Drop the reference to this page
	// even if no later mount replaces its consumer.
	signal?.addEventListener(
		"abort",
		() => {
			deliver = undefined;
		},
		{ once: true }
	);
	queue.setConsumer((params) => {
		if (!deliver) return;
		void (async () => {
			const files: File[] = [];
			for (const handle of params.files ?? []) {
				try {
					files.push(await handle.getFile());
				} catch {
					// One unreadable handle must not drop the readable rest.
				}
			}
			if (files.length > 0) await deliver?.(files);
		})();
	});
	return true;
}

/** True for `.md` / `.markdown` files (case-insensitive). */
export function isMarkdownFilename(name: string): boolean {
	const lower = name.toLowerCase();
	return lower.endsWith(".md") || lower.endsWith(".markdown");
}

/** Split launched files: markdown opens into the composer, the rest attach. */
export function splitLaunchFiles(files: File[]): {
	markdown: File[];
	rest: File[];
} {
	const markdown: File[] = [];
	const rest: File[] = [];
	for (const file of files) {
		if (isMarkdownFilename(file.name)) markdown.push(file);
		else rest.push(file);
	}
	return { markdown, rest };
}
