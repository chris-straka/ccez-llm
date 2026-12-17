import type { Chat } from "./chat";
import type { ChatProvider } from "./providers/types";
import { reviewChats } from "./grammarReview";

export const grammarReview = $state({
	running: false,
	status: "",
	start: undefined as (() => Promise<void>) | undefined
});
export function offerReview(
	chats: () => Chat[],
	resolve: () => Promise<ChatProvider | null>
) {
	grammarReview.start = async () => {
		if (grammarReview.running) return;
		grammarReview.running = true;
		try {
			const provider = await resolve();
			if (!provider) {
				grammarReview.status = "Set up a model first.";
				return;
			}
			await reviewChats(provider, chats(), (n, total) => {
				grammarReview.status = total
					? n === total
						? "Reviewed " + n + " items."
						: "Reviewing " + n + " of " + total
					: "No new study items.";
			});
		} catch {
			grammarReview.status = "Review interrupted. Retry to resume.";
		} finally {
			grammarReview.running = false;
		}
	};
	return () => {
		grammarReview.start = undefined;
	};
}
