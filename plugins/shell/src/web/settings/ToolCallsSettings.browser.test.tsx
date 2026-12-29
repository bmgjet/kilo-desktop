import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { ToolCalls } from "@kilo-desktop/plugin-core/contracts";

import { renderShell } from "../../testing";

describe("tool calls settings", () => {
	it("lists usage and sends manual, permission, and remap edits to the domain", async () => {
		const refresh = vi.fn(async () => ({ observed: 0, failed: 0 }));
		const addTool = vi.fn(async (_name: string) => {});
		const setPermission = vi.fn(async (_name: string, _permission: string | null) => {});
		const setRemap = vi.fn(async (_name: string, _remapTo: string | null) => {});
		await renderShell([], {
			core: (sdk) => {
				sdk.context.set("termsAccepted", true);
				sdk.domainObjects.provide(ToolCalls, () => ({
					initialState: {
						totalCalls: 4,
						uniqueTools: 1,
						tools: [
							{
								name: "powershell",
								count: 4,
								errors: 1,
								manual: false,
								permission: null,
								remapTo: null,
							},
						],
					},
					methods: {
						refresh,
						addTool: async ({ name }) => addTool(name),
						setPermission: async ({ name, permission }) => setPermission(name, permission),
						setRemap: async ({ name, remapTo }) => setRemap(name, remapTo),
					},
				}));
			},
		});
		window.location.hash = "#/settings/tool-calls";

		await expect.element(page.getByTestId("tool-calls-settings")).toBeVisible();
		await expect
			.poll(() => page.getByTestId("tool-calls-stats").element().textContent)
			.toContain("4 total calls across 1 unique tools");
		await expect
			.poll(() => page.getByTestId("tool-calls-row-powershell").element().textContent)
			.toContain("4 calls · 1 errors");

		await page.getByTestId("tool-calls-add-name").fill("new_tool");
		await page.getByTestId("tool-calls-add-submit").click();
		await expect.poll(() => addTool.mock.calls).toEqual([["new_tool"]]);

		await page.getByTestId("tool-calls-permission-powershell").click();
		await page.getByTestId("tool-calls-permission-powershell-allow").click();
		await expect.poll(() => setPermission.mock.calls).toEqual([["powershell", "allow"]]);

		await page.getByTestId("tool-calls-remap-powershell").fill("pwsh");
		await page.getByTestId("tool-calls-remap-save-powershell").click();
		await expect.poll(() => setRemap.mock.calls).toEqual([["powershell", "pwsh"]]);
	});
});
