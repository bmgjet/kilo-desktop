import { describe, expect, it } from "vitest";

import {
	advanceLiveDecode,
	createSpeedStatsBreakdown,
	createSpeedStatsData,
	detectStatus,
	extractStepSpeeds,
	liveDecodeInput,
	liveDecodeRate,
} from "./speed-stats";
import type { ThreadUsageMessage } from "./session-model-usage";

const assistantWithRawParts = (parts: unknown[]): ThreadUsageMessage => ({
	role: "assistant",
	metadata: { custom: { opencode: { parts } } },
});

describe("extractStepSpeeds", () => {
	it("extracts decode and prefill metrics with token and timing details", () => {
		const messages = [
			assistantWithRawParts([
				{
					type: "step-finish",
					metrics: { generation: 42.5, prompt: 1_200 },
					tokens: { input: 100, output: 40, reasoning: 5 },
					time: { start: 1_000, end: 2_000, elapsed: 1_000 },
				},
			]),
		];

		expect(extractStepSpeeds(messages)).toEqual([
			{
				index: 0,
				decodeTokensPerSecond: 42.5,
				prefillTokensPerSecond: 1_200,
				generatedTokens: 45,
				inputTokens: 100,
				elapsedMs: 1_000,
				timestamp: 2_000,
			},
		]);
	});

	it("derives prefill from input tokens when metrics are unavailable", () => {
		const messages = [
			assistantWithRawParts([
				{
					type: "data",
					name: "opencode-step-finish",
					data: {
						tokens: { input: 20, output: 10 },
						time: { start: 500, end: 1_500 },
					},
				},
			]),
		];

		expect(extractStepSpeeds(messages)).toEqual([
			{
				index: 0,
				decodeTokensPerSecond: null,
				prefillTokensPerSecond: 20,
				generatedTokens: 10,
				inputTokens: 20,
				elapsedMs: 1_000,
				timestamp: 1_500,
			},
		]);
	});

	it("uses message timing when a step omits its own timing", () => {
		const parts = [{ type: "step-finish", tokens: { input: 40, output: 5 } }];
		const messages = [
			{
				role: "assistant",
				metadata: {
					custom: {
						opencode: {
							parts,
							originalMessage: { time: { created: 100, completed: 1_100 } },
						},
					},
				},
			},
		];

		expect(extractStepSpeeds(messages)).toEqual([
			{
				index: 0,
				decodeTokensPerSecond: null,
				prefillTokensPerSecond: 40,
				generatedTokens: 5,
				inputTokens: 40,
				elapsedMs: 1_000,
				timestamp: 1_100,
			},
		]);
	});

	it("ignores non-assistant messages and malformed values", () => {
		const messages: ThreadUsageMessage[] = [
			{ role: "user", parts: [{ type: "step-finish" }] },
			assistantWithRawParts([
				{
					type: "step-finish",
					metrics: { generation: Number.NaN, prompt: -1 },
					tokens: { input: -5, output: Number.NaN, reasoning: -2 },
					time: { start: 10, end: 5 },
				},
			]),
		];

		expect(extractStepSpeeds(messages)).toEqual([
			{
				index: 0,
				decodeTokensPerSecond: null,
				prefillTokensPerSecond: null,
				generatedTokens: 0,
				inputTokens: 0,
				elapsedMs: 0,
				timestamp: 5,
			},
		]);
	});
});

describe("createSpeedStatsBreakdown", () => {
	const parent = {
		...assistantWithRawParts([
			{
				type: "step-finish",
				metrics: { generation: 10 },
				tokens: { input: 100, output: 10 },
				time: { start: 1_000, end: 2_000, elapsed: 1_000 },
			},
		]),
		id: "parent-message",
	};
	const child = {
		...assistantWithRawParts([
			{
				type: "step-finish",
				metrics: { generation: 20, prompt: 200 },
				tokens: { input: 200, output: 20 },
				time: { start: 3_000, end: 4_000, elapsed: 1_000 },
			},
		]),
		id: "child-message",
	};

	it("separates current, sub-agent, and combined views without double counting", () => {
		const data = createSpeedStatsBreakdown([parent, child], [child], false);
		const breakdown = data.breakdown!;

		expect(breakdown.session.steps).toHaveLength(2);
		expect(breakdown.subagents.steps).toHaveLength(1);
		expect(breakdown.combined.steps).toHaveLength(2);
		expect(breakdown.combined.currentDecode).toBe(20);
		expect(breakdown.combined.currentPrefill).toBe(200);
		expect(breakdown.combined.peakDecode).toBe(20);
		expect(breakdown.combined.peakPrefill).toBe(200);
		expect(breakdown.combined.averageDecode).toBe(15);
		expect(breakdown.combined.averagePrefill).toBe(150);
	});

	it("keeps session-only metrics distinct from sub-agent metrics", () => {
		const data = createSpeedStatsBreakdown([parent], [child], false);
		const breakdown = data.breakdown!;

		expect(breakdown.session.currentDecode).toBe(10);
		expect(breakdown.session.currentPrefill).toBe(100);
		expect(breakdown.subagents.currentDecode).toBe(20);
		expect(breakdown.subagents.currentPrefill).toBe(200);
		expect(breakdown.combined.currentDecode).toBe(20);
		expect(breakdown.combined.currentPrefill).toBe(200);
	});

	it("uses timestamps rather than collection order for the combined current step", () => {
		const data = createSpeedStatsBreakdown([child, parent], [], false);
		const combined = data.breakdown!.combined;

		expect(combined.steps.map((step) => step.timestamp)).toEqual([2_000, 4_000]);
		expect(combined.currentDecode).toBe(20);
		expect(combined.currentPrefill).toBe(200);
	});
});

describe("detectStatus", () => {
	it("is idle when the thread is not running", () => {
		expect(detectStatus([], false)).toBe("idle");
	});

	it("detects running projected and raw tool calls", () => {
		const projected = [
			{
				role: "assistant",
				parts: [{ type: "tool-call", status: { type: "running" } }],
			} as unknown as ThreadUsageMessage,
		];
		const raw = [
			assistantWithRawParts([{ type: "tool", tool: "bash", state: { status: "running" } }]),
		];

		expect(detectStatus(projected, true)).toBe("tool-call");
		expect(detectStatus(raw, true)).toBe("tool-call");
	});

	it("distinguishes reasoning, writing, and reading activity", () => {
		expect(
			detectStatus([assistantWithRawParts([{ type: "reasoning", text: "thinking" }])], true),
		).toBe("thinking");
		expect(detectStatus([assistantWithRawParts([{ type: "text", text: "answer" }])], true)).toBe(
			"writing",
		);
		expect(
			detectStatus(
				[assistantWithRawParts([{ type: "tool", tool: "read", state: { status: "completed" } }])],
				true,
			),
		).toBe("reading");
	});

	it("uses the current step rather than earlier reasoning or text", () => {
		const messages = [
			assistantWithRawParts([
				{ type: "reasoning", text: "old thought" },
				{ type: "step-finish" },
				{ type: "tool", tool: "read", state: { status: "completed" } },
			]),
		];

		expect(detectStatus(messages, true)).toBe("reading");
	});
});

describe("live decode", () => {
	it("estimates newly streamed content after the first observation", () => {
		const initial = advanceLiveDecode(null, "msg_1", 40, true, 1_000);
		expect(initial.tokensPerSecond).toBeNull();
		expect(initial.sample).toEqual({
			messageId: "msg_1",
			startedAt: 1_000,
			baselineLength: 40,
			contentLength: 40,
		});

		const next = advanceLiveDecode(initial.sample, "msg_1", 80, true, 2_000);
		expect(next.tokensPerSecond).toBe(10);
		expect(liveDecodeRate(next.sample!, 3_000)).toBe(5);
	});

	it("resets for a new message or a shrunken history and stops when idle", () => {
		const initial = advanceLiveDecode(null, "msg_1", 0, true, 1_000);
		const next = advanceLiveDecode(initial.sample, "msg_2", 20, true, 1_100);
		expect(next.sample?.messageId).toBe("msg_2");
		expect(next.sample?.baselineLength).toBe(20);
		expect(next.tokensPerSecond).toBeNull();

		const shrunken = advanceLiveDecode(next.sample, "msg_2", 10, true, 1_200);
		expect(shrunken.sample?.baselineLength).toBe(10);
		expect(advanceLiveDecode(shrunken.sample, "msg_2", 10, false, 1_300)).toEqual({
			sample: null,
			tokensPerSecond: null,
		});
	});

	it("reads text and reasoning from only the latest assistant message", () => {
		const messages = [
			{ ...assistantWithRawParts([{ type: "text", text: "old" }]), id: "msg_old" },
			{
				...assistantWithRawParts([
					{ type: "reasoning", text: "abcd" },
					{ type: "text", text: "efgh" },
				]),
				id: "msg_new",
			},
		];
		expect(liveDecodeInput(messages)).toEqual({ messageId: "msg_new", contentLength: 8 });
	});

	it("prefers an explicit live sample over finalized metadata", () => {
		const messages = [
			{
				...assistantWithRawParts([]),
				metadata: {
					custom: {},
					timing: { tokensPerSecond: 2 },
				},
			},
		] as unknown as ThreadUsageMessage[];
		const data = createSpeedStatsData(messages, true, { liveDecode: 12.5 });
		expect(data.currentDecode).toBe(12.5);
		expect(data.peakDecode).toBe(12.5);
	});
});
