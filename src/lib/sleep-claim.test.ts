import { describe, expect, it } from "vitest";
import { createSleepClaim } from "./sleep-claim";

function bridge() {
	const resolvers: ((id: number | null) => void)[] = [];
	const live = new Set<number>();
	let next = 1;
	const block = () =>
		new Promise<number | null>((resolve) => {
			const id = next++;
			resolvers.push(() => {
				live.add(id);
				resolve(id);
			});
		});
	const unblock = (id: number) => live.delete(id);
	const settle = async () => {
		while (resolvers.length) resolvers.shift()!(null);
		await Promise.resolve();
		await Promise.resolve();
	};
	return { block, unblock, live, settle, requests: () => next - 1 };
}

describe("createSleepClaim", () => {
	it("releases a claim that lands after the need passed", async () => {
		const b = bridge();
		const set = createSleepClaim(b.block, b.unblock);
		set(true);
		set(false);
		await b.settle();
		expect(b.live.size).toBe(0);
	});
});
