import { describe, expect, it } from "vitest";
import {
	alignTokens,
	DEFAULT_SEGMENT,
	ENVELOPE_FPS,
	findPauses,
	joinTokens,
	parseJson3,
	retimeClips,
	segmentClips,
	type Token
} from "./listenClips";

/** Uploaded creator-dub subtitles (MrBeast, Af6i6ChAVTw, fr): styled
 * segs with zero-width padding, no offsets, every cue twice. */
const ZW = "​";
function cue(start: number, dur: number, ...lines: string[]): object {
	const segs = [{ utf8: ZW }, { utf8: ZW }];
	lines.forEach((line, k) => {
		if (k > 0) segs.push({ utf8: `${ZW}\n${ZW}` });
		segs.push({ utf8: `${ZW} ${ZW}${line}${ZW} ${ZW}` });
	});
	return { tStartMs: start, dDurationMs: dur, segs };
}
const UPLOADED = JSON.stringify({
	events: [
		cue(0, 2067, "Vous pouvez retirer vos bandeaux !"),
		cue(0, 2067, "Vous pouvez retirer vos bandeaux !"),
		cue(
			3000,
			3467,
			"Celui qui sera le dernier ",
			"à quitter cette villa la gardera."
		),
		cue(
			3000,
			3467,
			"Celui qui sera le dernier ",
			"à quitter cette villa la gardera."
		),
		cue(6534, 1000, "On partira pas."),
		cue(7601, 1333, "Moi ? Jamais."),
		cue(9000, 1434, "On va vite le découvrir."),
		cue(
			14200,
			3401,
			"cette immense villa ",
			"d'une valeur d'un million de dollars…"
		),
		cue(
			17634,
			3167,
			"… ne contient pas une, deux, ",
			"trois, quatre, cinq, six,"
		),
		cue(20868, 1432, "mais bien sept chambres.")
	]
});

describe("parseJson3", () => {
	it("reads uploaded cues: no zero-width junk, duplicates dropped, words spread", () => {
		const tokens = parseJson3(UPLOADED);
		const text = joinTokens(tokens);
		expect(text).not.toMatch(/\u200b/);
		expect(text.match(/bandeaux/g)).toHaveLength(1);
		expect(text).toContain("Moi ? Jamais.");
		// The continuation "…" opening a cue is layout, not speech.
		expect(text).toContain("dollars… ne contient");
		const villa = tokens.find((t) => t.text === "Celui");
		expect(villa?.start).toBeCloseTo(3);
		// Words keep a natural pace inside a cue held on screen.
		const lastOfCue = tokens.find((t) => t.text === "gardera.");
		expect(lastOfCue && lastOfCue.end).toBeLessThanOrEqual(3 + 3.467 + 1e-9);
	});

	it("joins unspaced scripts without spaces", () => {
		const doc = JSON.stringify({
			events: [
				{
					tStartMs: 0,
					segs: [
						{ utf8: "今日" },
						{ utf8: "は", tOffsetMs: 300 },
						{ utf8: "雨", tOffsetMs: 500 },
						{ utf8: "です", tOffsetMs: 700 },
						{ utf8: "。", tOffsetMs: 900 }
					]
				}
			]
		});
		expect(joinTokens(parseJson3(doc))).toBe("今日は雨です。");
	});
});

function words(spec: string, gap = 0.1, per = 0.3): Token[] {
	let at = 0;
	return spec.split(" ").map((text) => {
		const t: Token = { text, start: at, end: at + per, space: true };
		at += per + (text.endsWith("|") ? 1.5 : gap);
		t.text = text.replace("|", "");
		return t;
	});
}

describe("segmentClips", () => {
	it("keeps every clip within bounds and in order, without overlaps", () => {
		const clips = segmentClips(parseJson3(UPLOADED));
		for (const [k, c] of clips.entries()) {
			expect(c.end - c.start).toBeLessThanOrEqual(DEFAULT_SEGMENT.maxSec + 1.5);
			const next = clips[k + 1];
			if (next) expect(c.end).toBeLessThanOrEqual(next.start + 1e-9);
		}
		expect(clips.map((c) => c.text).join(" ")).toBe(
			joinTokens(parseJson3(UPLOADED))
		);
	});

	it("pads clips without crossing into the neighbor's words", () => {
		const clips = segmentClips(
			words(
				"Un deux trois quatre cinq six sept huit.| Neuf dix onze douze treize quatorze quinze."
			)
		);
		const [a, b] = clips;
		expect(a?.start).toBe(0);
		expect(a && b && a.end <= b.start).toBe(true);
		expect(b && b.start < 0.4 * 8 + 1.5).toBe(true);
	});
});

/** An envelope (50 frames/s) of speech at -20 dB with quiet runs
 * (-60 dB) at the given [start, end) seconds. */
function envelope(seconds: number, quiet: [number, number][]): Uint8Array {
	const env = new Uint8Array(seconds * ENVELOPE_FPS).fill(80);
	for (const [a, b] of quiet)
		env.fill(40, Math.round(a * ENVELOPE_FPS), Math.round(b * ENVELOPE_FPS));
	return env;
}

/** Words at the given caption times, `.` ending each sentence. */
function timedWords(spec: [string, number][]): Token[] {
	return spec.map(([text, start], k) => ({
		text,
		start,
		end: spec[k + 1]?.[1] ?? start + 0.4,
		space: k > 0
	}));
}

describe("alignTokens", () => {
	// Captions run 1.5 s late: the track pauses at 2.5-3 s and
	// 5.5-6 s, the captions put the sentence ends at 4 s and 7 s.
	const late = timedWords([
		["Parlons", 1.5],
		["de", 2],
		["la", 2.5],
		["peste.", 3.5],
		["Nous", 4.5],
		["couvrons", 5],
		["ce", 5.5],
		["sujet.", 6.5],
		["Voilà.", 7.5]
	]);
	const env = envelope(10, [
		[2.5, 3],
		[5.5, 6]
	]);

	it("aligned clips end in the pause, and old clips follow", () => {
		const aligned = alignTokens(late, findPauses(env)) ?? [];
		const opts = { ...DEFAULT_SEGMENT, minSec: 0.3 };
		const clips = segmentClips(aligned, { ...opts, aligned: true });
		expect(clips.map((c) => c.text)).toEqual([
			"Parlons de la peste.",
			"Nous couvrons ce sujet.",
			"Voilà."
		]);
		expect(clips[0]?.end).toBeGreaterThanOrEqual(2.5);
		expect(clips[0]?.end).toBeLessThanOrEqual(3);
		expect(clips[1]?.start).toBeGreaterThanOrEqual(2.5);

		const old = segmentClips(late, opts);
		const moved = retimeClips(old, late, aligned);
		expect(moved?.map((c) => c.text)).toEqual(old.map((c) => c.text));
		expect(moved?.[1]?.start).toBeCloseTo(clips[1]?.start ?? NaN);
		expect(moved?.[1]?.end).toBeCloseTo(clips[1]?.end ?? NaN);
	});

	it("moved clips keep their words when the new times jump past a window", () => {
		const opts = { ...DEFAULT_SEGMENT, minSec: 0.3 };
		const old = segmentClips(late, opts);
		// Every word heard 2 s later: by start time alone, each clip's
		// first word would fall into the clip after it.
		const later = late.map((t) => ({
			...t,
			start: t.start + 2,
			end: t.end + 2
		}));
		const once = retimeClips(old, late, later) ?? [];
		const twice = retimeClips(once, late, later);
		expect(twice?.map((c) => c.text)).toEqual(old.map((c) => c.text));
		expect(twice?.[1]?.start).toBeCloseTo(once[1]?.start ?? NaN);
	});
});
