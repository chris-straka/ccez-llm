import { describe, expect, it } from "vitest";
import { pinArmStart, pinNow, settlePin } from "./viewportReflow";

describe("settlePin", () => {
	it("refreshes a stale baseline on closed geometry (rotation)", () => {
		const settled = settlePin(pinArmStart(), 800, 900, false);
		expect(settled.fullHeight).toBe(900);
		expect(settled.pin.armed).toBe(false);
	});

	it("stays disarmed while the native resize glides", () => {
		const settled = settlePin(pinNow(), 800, 500, true);
		expect(settled.pin).toEqual({ armed: false, sawOpen: false });
		expect(settled.fullHeight).toBe(800);
	});

	it("never stamps a shrunken baseline while an editable is focused", () => {
		// Native glide reads closed with the layout shrunk: stamping
		// it would poison the next episode into a mid-flight arm.
		const settled = settlePin(pinArmStart(), 800, 500, false, 100, false);
		expect(settled.pin.armed).toBe(false);
		expect(settled.fullHeight).toBe(800);
	});
});
