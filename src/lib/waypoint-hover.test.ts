// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { showMiddleWaypoint, watchWaypointHover } from "./waypoint-hover";

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});

it("centers fresh menus without moving a keyboard user or resetting a manual scroll on hover", () => {
	const list = document.body.appendChild(document.createElement("div"));
	const scroll = vi.fn();
	const rows = Array.from({ length: 6 }, () => {
		const button = list.appendChild(document.createElement("button"));
		button.setAttribute("role", "menuitem");
		button.scrollIntoView = vi.fn();
		return button;
	});
	rows[2]!.scrollIntoView = scroll;
	showMiddleWaypoint(list, "hover");
	expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
	list.scrollTop = 120;
	showMiddleWaypoint(list, "hover");
	list.scrollTop = 0;
	rows[0]!.focus();
	showMiddleWaypoint(list, "hover");
	expect(scroll).toHaveBeenCalledOnce();
	showMiddleWaypoint(list, "pin");
	expect(scroll).toHaveBeenCalledTimes(2);
	expect(document.activeElement).toBe(rows[0]);
});

it("measures a nearby pointer once per frame and stops on exit and teardown", () => {
	vi.useFakeTimers();
	vi.stubGlobal("matchMedia", () => ({ matches: false }));
	const rail = document.createElement("div");
	const measure = vi.fn(() => new DOMRect(100, 100, 20, 200));
	rail.getBoundingClientRect = measure;
	const stop = watchWaypointHover(rail);
	const move = (x: number) =>
		window.dispatchEvent(
			new MouseEvent("mousemove", { clientX: x, clientY: 175 })
		);
	move(36);
	move(38);
	vi.advanceTimersToNextFrame();
	expect(rail.classList.contains("wp-near")).toBe(true);
	expect(measure).toHaveBeenCalledOnce();
	move(35);
	vi.advanceTimersToNextFrame();
	expect(rail.classList.contains("wp-near")).toBe(false);
	move(100);
	document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
	vi.advanceTimersToNextFrame();
	expect(measure).toHaveBeenCalledTimes(2);
	move(100);
	stop?.();
	move(110);
	vi.runAllTimers();
	expect(measure).toHaveBeenCalledTimes(2);
});
