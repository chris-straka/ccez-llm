import { describe, expect, it, vi } from "vitest";
import {
	runAndroidOneTap,
	type AndroidOneTapDeps,
	RELEASES_URL,
	compareVersions,
	fetchLatestApk,
	pickApkAsset,
	runAndroidAutoUpdate,
	runAutoUpdate,
	runUpdateFlow,
	SWITCH_AFTER_AWAY_MS,
	switchOverDue,
	updateButtonLabel,
	updateRouteFor,
	type AutoUpdateDeps,
	type UpdateFlowDeps,
	type UpdaterUpdate,
	type UpdatePhase
} from "./updates";

describe("updateRouteFor", () => {
	it("routes dev shells to the dev message instead of the updater", () => {
		expect(updateRouteFor(false, true, true)).toEqual({ kind: "dev" });
		// Dev Android keeps the releases link (no self-update from dev).
		expect(updateRouteFor(true, true, true)).toEqual({
			kind: "releases",
			url: RELEASES_URL
		});
		// Web builds stay disabled regardless of dev.
		expect(updateRouteFor(false, false, true)).toEqual({ kind: "none" });
		// Release desktop shells still use the Tauri updater.
		expect(updateRouteFor(false, true, false)).toEqual({ kind: "updater" });
	});
});

/** A found update needs only its version for the flow; the rest of
the plugin class never runs under fakes. */
function fakeUpdate(version: string): UpdaterUpdate {
	return { version } as unknown as UpdaterUpdate;
}

function flowHarness(over: Partial<UpdateFlowDeps> = {}): {
	deps: UpdateFlowDeps;
	phases: UpdatePhase[];
	reports: string[];
} {
	const phases: UpdatePhase[] = [];
	const reports: string[] = [];
	const deps: UpdateFlowDeps = {
		checkForUpdate: async () => null,
		downloadAndInstall: async () => {},
		relaunchApp: async () => {},
		report: (message) => {
			reports.push(message);
		},
		onPhase: (phase) => {
			phases.push(phase);
		},
		...over
	};
	return { deps, phases, reports };
}

describe("runUpdateFlow", () => {
	it("downloads, installs, and relaunches when an update is found", async () => {
		const update = fakeUpdate("0.4.14");
		const relaunchApp = vi.fn();
		const seen: string[] = [];
		const { deps, reports } = flowHarness({
			checkForUpdate: async () => update,
			downloadAndInstall: async (_update, onEvent) => {
				onEvent({ event: "Started", data: { contentLength: 200 } });
				onEvent({ event: "Progress", data: { chunkLength: 50 } });
				onEvent({ event: "Progress", data: { chunkLength: 150 } });
				onEvent({ event: "Finished" });
			},
			relaunchApp,
			onPhase: (phase) => {
				seen.push(updateButtonLabel(phase));
			}
		});
		await runUpdateFlow(deps);
		expect(reports).toEqual(["Version 0.4.14 found — downloading it now."]);
		expect(relaunchApp).toHaveBeenCalledTimes(1);
		expect(seen).toEqual([
			"Checking…",
			"Downloading… 0%",
			"Downloading… 25%",
			"Downloading… 99%",
			"Installing…",
			"Restarting…"
		]);
	});

	it("falls back to the releases page when the install fails", async () => {
		const update = fakeUpdate("0.4.14");
		const relaunchApp = vi.fn();
		const { deps, reports } = flowHarness({
			checkForUpdate: async () => update,
			downloadAndInstall: async () => {
				throw new Error("signature mismatch");
			},
			relaunchApp
		});
		await runUpdateFlow(deps);
		expect(reports).toHaveLength(2);
		expect(reports[1]).toContain("0.4.14");
		expect(reports[1]).toContain(RELEASES_URL);
		expect(relaunchApp).not.toHaveBeenCalled();
	});
});

describe("pickApkAsset", () => {
	const apk = (name: string) => ({
		name,
		browser_download_url: `https://example.com/${name}`
	});
	it("prefers the exact arm64 asset, else the first apk", () => {
		expect(
			pickApkAsset([apk("notes.txt"), apk("CcezLLM-android-arm64.apk")])
		).toBe("https://example.com/CcezLLM-android-arm64.apk");
		expect(pickApkAsset([apk("other.apk")])).toBe(
			"https://example.com/other.apk"
		);
		expect(pickApkAsset([apk("notes.txt")])).toBeNull();
		expect(pickApkAsset([])).toBeNull();
	});
});

describe("compareVersions", () => {
	it("compares dotted versions with or without a v", () => {
		expect(compareVersions("v0.4.18", "0.4.18")).toBe(0);
		expect(compareVersions("v0.4.19", "0.4.18")).toBe(1);
		expect(compareVersions("0.4.18", "v0.5.0")).toBe(-1);
		expect(compareVersions("0.4.9", "0.4.18")).toBe(-1);
		expect(compareVersions("1.0", "0.9.9")).toBe(1);
	});
});

describe("fetchLatestApk", () => {
	const release = (tag: string, names: string[]) =>
		({
			ok: true,
			status: 200,
			json: async () => ({
				tag_name: tag,
				assets: names.map((name) => ({
					name,
					browser_download_url: `https://example.com/${name}`
				}))
			})
		}) as unknown as Response;
	const fetchOf = (response: Response) =>
		(async () => response) as unknown as typeof fetch;
	it("returns the apk when newer, null when current", async () => {
		await expect(
			fetchLatestApk(
				fetchOf(release("v0.4.19", ["CcezLLM-android-arm64.apk"])),
				"0.4.18"
			)
		).resolves.toEqual({
			version: "v0.4.19",
			url: "https://example.com/CcezLLM-android-arm64.apk"
		});
		await expect(
			fetchLatestApk(
				fetchOf(release("v0.4.18", ["CcezLLM-android-arm64.apk"])),
				"0.4.18"
			)
		).resolves.toBeNull();
	});
	it("throws without a tag, an apk, or a response", async () => {
		await expect(
			fetchLatestApk(fetchOf(release("v0.4.19", ["notes.txt"])), "0.4.18")
		).rejects.toThrow("no APK");
		await expect(
			fetchLatestApk(
				fetchOf({
					ok: false,
					status: 404,
					json: async () => ({})
				} as unknown as Response),
				"0.4.18"
			)
		).rejects.toThrow("404");
	});
});

describe("runAutoUpdate", () => {
	const update = { version: "9.9.9" } as UpdaterUpdate;
	function deps(over: Partial<AutoUpdateDeps> = {}) {
		const calls: string[] = [];
		let restart: (() => Promise<void>) | null = null;
		const d: AutoUpdateDeps = {
			checkForUpdate: async () => update,
			download: async () => void calls.push("download"),
			install: async () => void calls.push("install"),
			relaunchApp: async () => void calls.push("relaunch"),
			installNow: true,
			announce: (version, run) => {
				calls.push(`announce ${version}`);
				restart = run;
			},
			...over
		};
		return { d, calls, restart: () => restart?.() };
	}

	it("downloads, installs, and announces where installing is safe", async () => {
		const t = deps();
		expect(await runAutoUpdate(t.d)).toBe("9.9.9");
		expect(t.calls).toEqual(["download", "install", "announce 9.9.9"]);
		await t.restart();
		expect(t.calls.slice(3)).toEqual(["relaunch"]);
	});

	it("waits for the restart tap to install on Windows", async () => {
		const t = deps({ installNow: false });
		await runAutoUpdate(t.d);
		expect(t.calls).toEqual(["download", "announce 9.9.9"]);
		await t.restart();
		expect(t.calls.slice(2)).toEqual(["install", "relaunch"]);
	});
});

describe("switchOverDue", () => {
	const ready = {
		ready: true,
		awayMs: SWITCH_AFTER_AWAY_MS,
		busy: false,
		typing: false
	};
	it("waits for a break, an idle chat and an empty prompt", () => {
		expect(switchOverDue({ ...ready, awayMs: SWITCH_AFTER_AWAY_MS - 1 })).toBe(
			false
		);
		expect(switchOverDue({ ...ready, busy: true })).toBe(false);
		expect(switchOverDue({ ...ready, typing: true })).toBe(false);
		expect(switchOverDue({ ...ready, ready: false })).toBe(false);
	});
});

describe("runAndroidAutoUpdate", () => {
	it("downloads a newer APK quietly and offers the install", async () => {
		const announce = vi.fn();
		const download = vi.fn(async () => "/cache/update.apk");
		const version = await runAndroidAutoUpdate({
			currentVersion: async () => "0.49.0",
			latest: async () => ({ version: "v0.50.0", url: "https://x/app.apk" }),
			download,
			announce
		});
		expect(version).toBe("v0.50.0");
		expect(download).toHaveBeenCalledWith("https://x/app.apk");
		expect(announce).toHaveBeenCalledWith("v0.50.0", "/cache/update.apk");
	});
	it("does nothing when current, and stays quiet on failure", async () => {
		const announce = vi.fn();
		expect(
			await runAndroidAutoUpdate({
				currentVersion: async () => "0.50.0",
				latest: async () => null,
				download: async () => "",
				announce
			})
		).toBeNull();
		expect(
			await runAndroidAutoUpdate({
				currentVersion: async () => "0.49.0",
				latest: async () => {
					throw new Error("offline");
				},
				download: async () => "",
				announce
			})
		).toBeNull();
		expect(announce).not.toHaveBeenCalled();
	});
});

describe("runAndroidOneTap", () => {
	const deps = (over: Partial<AndroidOneTapDeps> = {}) => {
		const said: string[] = [];
		const calls: string[] = [];
		return {
			said,
			calls,
			deps: {
				currentVersion: async () => "0.61.0",
				latest: async () => ({ version: "v0.62.0", url: "https://x/app.apk" }),
				download: async (url: string) => {
					calls.push(`download ${url}`);
					return "/cache/app.apk";
				},
				install: async (path: string) => {
					calls.push(`install ${path}`);
					return "installing";
				},
				say: (m: string) => said.push(m),
				...over
			} satisfies AndroidOneTapDeps
		};
	};

	it("installs an APK already downloaded without fetching again", async () => {
		const t = deps({ ready: "/cache/old.apk" });
		await runAndroidOneTap(t.deps);
		expect(t.calls).toEqual(["install /cache/old.apk"]);
	});
});
