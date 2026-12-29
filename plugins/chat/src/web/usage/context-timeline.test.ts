import { describe, expect, it } from "vitest";

import { extractContextTimeline } from "./context-timeline";
import type { ThreadUsageMessage } from "./session-model-usage";

const step = (
	id: string,
	input: number,
	output: number,
	reasoning = 0,
	cacheRead = 0,
	cacheWrite = 0,
) => ({
	id,
	type: "step-finish",
	tokens: {
		input,
		output,
		reasoning,
		cache: { read: cacheRead, write: cacheWrite },
	},
	time: { start: 100, end: 200, elapsed: 100 },
});

describe("extractContextTimeline", () => {
	it("extracts raw and projected steps with per-step context occupancy", () => {
		const messages: ThreadUsageMessage[] = [
			{ role: "user" },
			{
				role: "assistant",
				metadata: {
					custom: {
						opencode: {
							parts: [step("step-1", 100, 20, 5, 7, 3)],
						},
					},
				},
			},
			{
				role: "assistant",
				parts: [
					{
						type: "data",
						name: "opencode-step-finish",
						data: {
							id: "step-2",
							tokens: {
								input: 200,
								output: 30,
								reasoning: 10,
								cache: { read: 20, write: 5 },
							},
							time: { start: 300, end: 400, elapsed: 100 },
						},
					},
				],
			},
		];

		const result = extractContextTimeline(messages, 1_000);

		expect(result.compactions).toBe(0);
		expect(result.peakUsed).toBe(265);
		expect(result.points).toEqual([
			{
				index: 0,
				stepId: "step-1",
				timestamp: 200,
				contextUsed: 135,
				inputTokens: 100,
				outputTokens: 20,
				reasoningTokens: 5,
				cacheRead: 7,
				cacheWrite: 3,
				isCompaction: false,
			},
			{
				index: 1,
				stepId: "step-2",
				timestamp: 400,
				contextUsed: 265,
				inputTokens: 200,
				outputTokens: 30,
				reasoningTokens: 10,
				cacheRead: 20,
				cacheWrite: 5,
				isCompaction: false,
			},
		]);
	});

	it("marks compaction and resets context to the summary size", () => {
		const messages: ThreadUsageMessage[] = [
			{
				role: "assistant",
				metadata: {
					custom: {
						opencode: {
							parts: [step("step-1", 800, 100)],
						},
					},
				},
			},
			{
				role: "assistant",
				parts: [
					{
						type: "data",
						name: "opencode-compaction",
						data: {
							id: "compaction-1",
							auto: true,
							overflow: false,
							createdAt: 250,
							summaryTokens: { input: 40, output: 5 },
						},
					},
				],
			},
			{
				role: "assistant",
				metadata: {
					custom: {
						opencode: {
							parts: [step("step-2", 50, 10)],
						},
					},
				},
			},
		];

		const result = extractContextTimeline(messages, 1_000);

		expect(result.compactions).toBe(1);
		expect(result.peakUsed).toBe(900);
		expect(result.points).toHaveLength(3);
		expect(result.points[1]).toMatchObject({
			index: 1,
			contextUsed: 45,
			isCompaction: true,
			compactionAuto: true,
			compactionOverflow: false,
			timestamp: 250,
		});
		expect(result.points[2]).toMatchObject({ index: 2, contextUsed: 60 });
	});

	it("keeps valid zero-token steps", () => {
		const messages: ThreadUsageMessage[] = [
			{
				role: "assistant",
				metadata: {
					custom: {
						opencode: {
							parts: [step("step-zero", 0, 0)],
						},
					},
				},
			},
		];

		const result = extractContextTimeline(messages, 1_000);

		expect(result.points).toHaveLength(1);
		expect(result.points[0]).toMatchObject({ contextUsed: 0, stepId: "step-zero" });
	});

	it("returns an empty timeline for missing or malformed data", () => {
		const messages: ThreadUsageMessage[] = [
			{ role: "user", parts: [{ type: "step-finish" }] },
			{
				role: "assistant",
				metadata: {
					custom: {
						opencode: {
							parts: [
								{ type: "step-finish", tokens: { input: -10, output: Number.NaN } },
								{ type: "text", text: "not a step" },
							],
						},
					},
				},
			},
		];

		expect(extractContextTimeline(messages, 1_000)).toEqual({
			points: [],
			compactions: 0,
			peakUsed: 0,
		});
	});
});
