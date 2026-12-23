import { describe, it, expect } from "vitest";
import {
	isMessageTap,
	isTouchTablet,
	messageFoldSwipe,
	visibleProviderIds,
	isThreeFingerTap,
	threeFingerSwipeDir
} from "./platform";

const ANDROID_UA =
	"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const MAC_UA =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

describe("isTouchTablet", () => {
	const IPAD_DESKTOP_UA =
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
	it("sends desktop-mode iPads to the touch UI", () => {
		expect(
			isTouchTablet({
				ua: IPAD_DESKTOP_UA,
				coarse: true,
				maxTouchPoints: 5,
				smallestScreenDim: 820
			})
		).toBe(true);
	});
	it("keeps real Macs, touchscreen laptops, and phones out", () => {
		// Real Mac: Macintosh UA, no touch points.
		expect(
			isTouchTablet({
				ua: MAC_UA,
				coarse: false,
				maxTouchPoints: 0,
				smallestScreenDim: 900
			})
		).toBe(false);
		// Touchscreen laptop: fine primary pointer.
		expect(
			isTouchTablet({
				ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
				coarse: false,
				maxTouchPoints: 10,
				smallestScreenDim: 900
			})
		).toBe(false);
		// Phone-size touch device: below the tablet cutoff.
		expect(
			isTouchTablet({
				ua: ANDROID_UA,
				coarse: true,
				maxTouchPoints: 5,
				smallestScreenDim: 412
			})
		).toBe(false);
		// No touch hardware at all.
		expect(
			isTouchTablet({
				ua: MAC_UA,
				coarse: false,
				maxTouchPoints: 0,
				smallestScreenDim: 412
			})
		).toBe(false);
	});
});

describe("messageFoldSwipe", () => {
	it("rejects short drags, vertical scrolls, and taps", () => {
		expect(messageFoldSwipe(220, 500, 180, 500)).toBe(false); // too short
		expect(messageFoldSwipe(220, 500, 30, 700)).toBe(false); // vertical
		expect(messageFoldSwipe(220, 500, 221, 500)).toBe(false); // tap
	});
});

describe("visibleProviderIds", () => {
	const CLOUD = ["deepseek", "deepseek-mac", "deepseek-login"];
	it("lists the site's login route on the website only", () => {
		const apps = CLOUD.filter((id) => id !== "deepseek-login");
		expect(
			visibleProviderIds(CLOUD, {
				android: false,
				online: true,
				local: false,
				shell: true
			})
		).toEqual(apps);
		expect(
			visibleProviderIds(CLOUD, {
				android: true,
				online: true,
				local: false,
				shell: true
			})
		).toEqual(apps);
		expect(
			visibleProviderIds(CLOUD, {
				android: false,
				online: true,
				local: false,
				shell: false
			})
		).toEqual(CLOUD);
	});
	it("keeps only local on offline Android", () => {
		const all = [...CLOUD, "local-mlkit"];
		expect(
			visibleProviderIds(all, { android: true, online: false, local: true })
		).toEqual(["local-mlkit"]);
		expect(
			visibleProviderIds(all, { android: true, online: false, local: false })
		).toEqual([]);
	});
});

describe("threeFingerSwipeDir", () => {
	it("rejects short glides, still taps, and steep diagonals", () => {
		expect(threeFingerSwipeDir(100, 600, 140, 600)).toBeNull(); // too short
		expect(threeFingerSwipeDir(200, 500, 205, 502)).toBeNull(); // tap jitter
		expect(threeFingerSwipeDir(100, 600, 300, 400)).toBeNull(); // diagonal
	});
});

describe("isThreeFingerTap", () => {
	it("accepts a still three-finger tap, rejects everything else", () => {
		expect(isThreeFingerTap(3, 4, 180)).toBe(true);
		expect(isThreeFingerTap(2, 4, 180)).toBe(false);
		expect(isThreeFingerTap(3, 40, 180)).toBe(false);
		expect(isThreeFingerTap(3, 4, 900)).toBe(false);
	});
});

it("keeps holds, drags, scrolling and controls out of message taps", () => {
	const start = {
		x: 20,
		y: 44,
		at: 1000,
		leftAt: null,
		scrollTop: 100,
		zone: "message" as const
	};
	const end = { clientX: 21, clientY: 40 };
	expect(isMessageTap(start, end, 1150, 100)).toBe(true);
	expect(isMessageTap(start, end, 1550, 100)).toBe(false);
	expect(isMessageTap({ ...start, leftAt: 1070 }, end, 1150, 100)).toBe(false);
	expect(isMessageTap(start, end, 1150, 175)).toBe(false);
	expect(isMessageTap({ ...start, zone: "other" }, end, 1150, 100)).toBe(false);
});
