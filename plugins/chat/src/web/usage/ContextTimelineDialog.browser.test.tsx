import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

const timeline = vi.hoisted(() => ({
	points: [
		{
			index: 0,
			stepId: "step-1",
			contextUsed: 900,
			inputTokens: 800,
			outputTokens: 100,
			reasoningTokens: 0,
			cacheRead: 0,
			cacheWrite: 0,
			isCompaction: false,
		},
		{
			index: 1,
			stepId: "compaction-1",
			contextUsed: 45,
			inputTokens: 40,
			outputTokens: 5,
			reasoningTokens: 0,
			cacheRead: 0,
			cacheWrite: 0,
			isCompaction: true,
			compactionAuto: true,
			compactionOverflow: false,
		},
		{
			index: 2,
			stepId: "step-2",
			contextUsed: 60,
			inputTokens: 50,
			outputTokens: 10,
			reasoningTokens: 0,
			cacheRead: 0,
			cacheWrite: 0,
			isCompaction: false,
		},
	],
	compactions: 1,
	peakUsed: 900,
	contextWindow: 1_000,
}));

vi.mock("./use-context-timeline", () => ({
	useContextTimeline: () => timeline,
}));

import { ContextTimelineDialog } from "./ContextTimelineDialog";

afterEach(() => cleanup());

describe("ContextTimelineDialog", () => {
	it("opens a dialog with stats and compaction markers", async () => {
		render(<ContextTimelineDialog />);
		await page.getByRole("button", { name: "View context timeline" }).click();

		const dialog = page.getByTestId("kilo-context-timeline-dialog");
		await expect.element(dialog).toBeVisible();
		await expect
			.element(page.getByTestId("kilo-context-timeline-current").getByText("6%", { exact: true }))
			.toBeVisible();
		await expect
			.element(page.getByTestId("kilo-context-timeline-peak").getByText("90%", { exact: true }))
			.toBeVisible();
		await expect
			.element(
				page.getByTestId("kilo-context-timeline-compactions").getByText("1", { exact: true }),
			)
			.toBeVisible();
		await expect
			.element(page.getByTestId("kilo-context-timeline-steps").getByText("2", { exact: true }))
			.toBeVisible();
		await expect.element(page.getByTestId("kilo-context-compaction-marker")).toBeVisible();
		await expect.element(page.getByTestId("kilo-context-timeline-line")).toBeVisible();
	});

	it("uses supplied messages and context window", async () => {
		render(
			<ContextTimelineDialog
				messages={[
					{
						role: "assistant",
						metadata: {
							custom: {
								opencode: {
									parts: [
										{
											type: "step-finish",
											tokens: {
												input: 100,
												output: 20,
												reasoning: 5,
												cache: { read: 7, write: 3 },
											},
											time: { start: 100, end: 200 },
										},
									],
								},
							},
						},
					},
				]}
				contextWindow={1_000}
			/>,
		);
		await page.getByRole("button", { name: "View context timeline" }).click();

		await expect
			.element(page.getByTestId("kilo-context-timeline-current").getByText("14%", { exact: true }))
			.toBeVisible();
		await expect
			.element(page.getByTestId("kilo-context-timeline-steps").getByText("1", { exact: true }))
			.toBeVisible();
	});
});
