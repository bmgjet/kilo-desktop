import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { renderInKernel } from "../../test/kernel-harness";
import type * as SpeedStatsHooks from "./use-speed-stats";

const stats = vi.hoisted(() => ({
	visible: true,
	data: {
		currentDecode: 42.5,
		currentPrefill: 1_200,
		peakDecode: 90,
		peakPrefill: 1_500,
		averageDecode: 20,
		status: "writing",
		steps: [
			{
				index: 0,
				decodeTokensPerSecond: 42.5,
				prefillTokensPerSecond: 1_200,
				generatedTokens: 45,
				inputTokens: 100,
				elapsedMs: 1_000,
				timestamp: 2_000,
			},
		],
	},
}));

vi.mock("./use-speed-stats", async (importOriginal) => {
	const actual = await importOriginal<typeof SpeedStatsHooks>();
	return { ...actual, useSpeedStats: () => stats };
});

import { SpeedStatsButton } from "./SpeedStatsButton";

beforeEach(() => {
	stats.visible = true;
});

afterEach(() => {
	cleanup();
	Reflect.deleteProperty(stats.data, "breakdown");
});

describe("SpeedStatsButton", () => {
	it("opens current, peak, average, status, and recent step statistics", async () => {
		render(<SpeedStatsButton />);
		await page.getByRole("button", { name: "View speed statistics" }).click();

		await expect.element(page.getByTestId("kilo-speed-stats-dialog")).toBeVisible();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-decode").getByText("42.5", { exact: true }),
			)
			.toBeVisible();
		await expect
			.element(page.getByTestId("kilo-speed-stats-peak-decode").getByText("90.0", { exact: true }))
			.toBeVisible();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-prefill").getByText("1200", { exact: true }),
			)
			.toBeVisible();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-average-decode").getByText("20.0", { exact: true }),
			)
			.toBeVisible();
		await expect
			.element(page.getByTestId("kilo-speed-stats-status-badge"))
			.toHaveTextContent("Writing");
		await expect.element(page.getByTestId("kilo-speed-stats-step")).toBeVisible();
	});

	it("is hidden for a draft chat", async () => {
		stats.visible = false;
		render(<SpeedStatsButton />);
		await expect.element(page.getByTestId("kilo-speed-stats-trigger")).not.toBeInTheDocument();
	});

	it("uses messages supplied by a sub-agent", async () => {
		const queryClient = new QueryClient();
		await renderInKernel(
			<QueryClientProvider client={queryClient}>
				<SpeedStatsButton
					messages={[
						{
							role: "assistant",
							metadata: {
								custom: {
									opencode: {
										parts: [
											{
												type: "step-finish",
												metrics: { generation: 42.5 },
												tokens: { input: 100, output: 40 },
												time: { start: 1_000, end: 2_000, elapsed: 1_000 },
											},
										],
									},
								},
							},
						},
					]}
				/>
			</QueryClientProvider>,
		);
		await page.getByRole("button", { name: "View speed statistics" }).click();

		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-decode").getByText("42.5", { exact: true }),
			)
			.toBeVisible();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-prefill").getByText("100", { exact: true }),
			)
			.toBeVisible();
	});

	it("breaks down session, sub-agent, and deduplicated combined statistics", async () => {
		const session = {
			...stats.data,
			currentDecode: 10,
			currentPrefill: 100,
			peakDecode: 10,
			peakPrefill: 100,
			averageDecode: 10,
			averagePrefill: 100,
		};
		const subagents = {
			...stats.data,
			currentDecode: 20,
			currentPrefill: 200,
			peakDecode: 20,
			peakPrefill: 200,
			averageDecode: 20,
			averagePrefill: 200,
		};
		const combined = {
			...stats.data,
			currentDecode: 30,
			currentPrefill: 300,
			peakDecode: 30,
			peakPrefill: 300,
			averageDecode: 15,
			averagePrefill: 150,
		};
		Object.assign(stats.data, { breakdown: { session, subagents, combined } });
		render(<SpeedStatsButton />);
		await page.getByRole("button", { name: "View speed statistics" }).click();

		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-decode").getByText("30.0", { exact: true }),
			)
			.toBeVisible();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-average-prefill").getByText("150", { exact: true }),
			)
			.toBeVisible();

		await page.getByTestId("kilo-speed-stats-tab-session").click();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-decode").getByText("10.0", { exact: true }),
			)
			.toBeVisible();
		await page.getByTestId("kilo-speed-stats-tab-subagents").click();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-decode").getByText("20.0", { exact: true }),
			)
			.toBeVisible();
		await page.getByTestId("kilo-speed-stats-tab-combined").click();
		await expect
			.element(
				page.getByTestId("kilo-speed-stats-current-decode").getByText("30.0", { exact: true }),
			)
			.toBeVisible();
	});
});
