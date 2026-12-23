import { describe, expect, it } from "vitest";
import {
	SCROLLKEY_DU_VELOCITY_PX_S,
	SCROLLKEY_JK_VELOCITY_PX_S,
	SCROLL_HOLD_RAMP_MS,
	clampTapDy,
	holdGlideVelocity
} from "./scrollkeys";

describe("clampTapDy", () => {
	it("clamps huge-type skip steps to a viewport fraction", () => {
		// 216px at 240% type against an 800px viewport: 518px would
		// cross 65% per tap, so the tap stays at 40% instead.
		expect(clampTapDy(518.4, 800)).toBeCloseTo(320, 6);
		expect(clampTapDy(-518.4, 800)).toBeCloseTo(-320, 6);
	});
});

describe("holdGlideVelocity", () => {
	it("ramps d/u from j/k speed to peak over the ramp window", () => {
		expect(holdGlideVelocity("d", 0)).toBe(SCROLLKEY_JK_VELOCITY_PX_S);
		expect(holdGlideVelocity("d", SCROLL_HOLD_RAMP_MS / 2)).toBe(
			(SCROLLKEY_JK_VELOCITY_PX_S + SCROLLKEY_DU_VELOCITY_PX_S) / 2
		);
		expect(holdGlideVelocity("d", SCROLL_HOLD_RAMP_MS)).toBe(
			SCROLLKEY_DU_VELOCITY_PX_S
		);
		expect(holdGlideVelocity("d", 10_000)).toBe(SCROLLKEY_DU_VELOCITY_PX_S);
		expect(holdGlideVelocity("u", 0)).toBe(-SCROLLKEY_JK_VELOCITY_PX_S);
		expect(holdGlideVelocity("u", SCROLL_HOLD_RAMP_MS)).toBe(
			-SCROLLKEY_DU_VELOCITY_PX_S
		);
	});
});
