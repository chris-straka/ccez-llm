import { describe, it, expect, vi } from "vitest";
import {
	ensureReplyNotificationPermission,
	notifyReplyDone,
	notifyReplyDoneAsync,
	shouldNotifyReplyDone,
	REPLY_NOTIFICATION_ID
} from "./studyMedia";

describe("shouldNotifyReplyDone", () => {
	it("stays silent when focused or unpermitted", () => {
		expect(
			shouldNotifyReplyDone({
				hidden: false,
				focused: true,
				permission: "granted"
			})
		).toBe(false);
		expect(
			shouldNotifyReplyDone({
				hidden: true,
				focused: false,
				permission: "default"
			})
		).toBe(false);
		expect(
			shouldNotifyReplyDone({
				hidden: true,
				focused: false,
				permission: "denied"
			})
		).toBe(false);
	});
});

describe("notification wrappers", () => {
	function notifCtor(
		permission: string,
		requestPermission?: () => Promise<string>
	) {
		const ctor = vi.fn();
		return Object.assign(ctor, { permission, requestPermission });
	}

	it("asks only when undecided", async () => {
		expect(await ensureReplyNotificationPermission(notifCtor("granted"))).toBe(
			"granted"
		);
		const ask = notifCtor("default", async () => "granted");
		expect(await ensureReplyNotificationPermission(ask)).toBe("granted");
		expect(await ensureReplyNotificationPermission(undefined)).toBe(
			"unsupported"
		);
	});

	it("notifies title-only through the gate, never throws", () => {
		const ctor = notifCtor("granted");
		expect(
			notifyReplyDone("Reply finished", { notif: ctor, hidden: true })
		).toBe(true);
		expect(ctor).toHaveBeenCalledTimes(1);
		expect(ctor).toHaveBeenCalledWith("Reply finished");
		// Focused: silent.
		expect(
			notifyReplyDone("Reply finished", {
				notif: ctor,
				hidden: false,
				focused: true
			})
		).toBe(false);
		// Unpermitted: silent.
		expect(
			notifyReplyDone("Reply finished", {
				notif: notifCtor("default"),
				hidden: true
			})
		).toBe(false);
		// Unsupported: silent.
		expect(
			notifyReplyDone("Reply finished", {
				notif: undefined,
				hidden: true
			})
		).toBe(false);
	});
});

describe("shell-aware notifications", () => {
	function plugin(granted: boolean) {
		return {
			isPermissionGranted: vi.fn(async () => granted),
			requestPermission: vi.fn(async () => "granted"),
			sendNotification: vi.fn(),
			createChannel: vi.fn(async () => {}),
			cancel: vi.fn(async () => {})
		};
	}

	it("notifies natively when granted, silently otherwise", async () => {
		const p = plugin(true);
		expect(
			await notifyReplyDoneAsync("Reply finished", {
				shell: true,
				plugin: p,
				hidden: true
			})
		).toBe(true);
		expect(p.sendNotification).toHaveBeenCalledTimes(1);
		// Title-only: no reply excerpt rides along.
		const sent = p.sendNotification.mock.calls[0]?.[0] as
			Record<string, unknown> | undefined;
		expect(sent).not.toHaveProperty("body");
		// The ping carries the fixed id with autoCancel, so finishes
		// replace each other instead of stacking in the shade.
		expect(p.sendNotification).toHaveBeenCalledWith(
			expect.objectContaining({ id: REPLY_NOTIFICATION_ID, autoCancel: true })
		);
		// Focused: silent without touching the plugin sender.
		p.sendNotification.mockClear();
		expect(
			await notifyReplyDoneAsync("Reply finished", {
				shell: true,
				plugin: p,
				hidden: false,
				focused: true
			})
		).toBe(false);
		expect(p.sendNotification).not.toHaveBeenCalled();
		// Ungranted shell without a web ctor: silent.
		const denied = plugin(false);
		denied.requestPermission = vi.fn(async () => "denied");
		expect(
			await notifyReplyDoneAsync("Reply finished", {
				shell: true,
				plugin: { ...denied, isPermissionGranted: async () => false },
				notif: undefined,
				hidden: true
			})
		).toBe(false);
	});
});
