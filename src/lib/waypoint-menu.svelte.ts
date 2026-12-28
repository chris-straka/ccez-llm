import {
	activeChat,
	trimPointIndex,
	waypointIndexAt,
	waypointOffsets,
	waypoints,
	type ChatState
} from "./chat";

interface WaypointHost {
	readonly box: HTMLElement | undefined;
	readonly previewing: boolean;
	jump(index: number): void;
	tap(): void;
}

/** The desktop rail and the phone's composer button open the same menu.
 * A sidebar preview borrows the scroll box but has no waypoints of its own. */
export function createWaypointMenu(state: ChatState, host: WaypointHost) {
	const chat = $derived(activeChat(state));
	const points = $derived(waypoints(state, chat));
	let open = $state(false);
	let position = $state(1);

	function refresh() {
		if (host.previewing) return;
		const box = host.box;
		if (!box || !points.length) {
			position = 1;
			return;
		}
		const offsets = waypointOffsets(
			points,
			trimPointIndex(chat),
			(index) =>
				box.querySelector<HTMLElement>(`#msg-${index}`)?.offsetTop ?? null
		);
		position = waypointIndexAt(offsets, box.scrollTop);
	}

	/** Subscribe synchronously to the chat and trim marker. Measure after
	 * layout, including when the thread changes without a scroll event. */
	function watchPosition() {
		if (host.previewing) return;
		void chat.trimmedThrough;
		if (!host.box || !points.length) {
			position = 1;
			return;
		}
		const frame = requestAnimationFrame(refresh);
		return () => cancelAnimationFrame(frame);
	}

	return {
		get points() {
			return points;
		},
		get messages() {
			return chat.messages;
		},
		get position() {
			return position;
		},
		get open() {
			return open;
		},
		toggle: () => {
			open = !open;
			host.tap();
		},
		close: () => {
			open = false;
		},
		jump(index: number) {
			host.jump(index);
			open = false;
			host.tap();
		},
		refresh,
		watchPosition
	};
}

export type WaypointMenu = ReturnType<typeof createWaypointMenu>;
