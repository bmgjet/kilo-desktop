import { describe, expect, it } from "vitest";

import {
	addManualTool,
	deriveToolCallsState,
	emptyToolCallsData,
	parseToolCallsData,
	recordToolObservation,
	setToolPermission,
	setToolRemap,
} from "./store";

describe("tool calls storage", () => {
	it("replaces a chat observation and aggregates the latest counts across chats", () => {
		const first = recordToolObservation(emptyToolCallsData(), {
			chatId: "chat-1",
			tools: [
				{ name: "powershell", count: 2, errors: 1 },
				{ name: "read", count: 1, errors: 0 },
			],
		});
		const replaced = recordToolObservation(first, {
			chatId: "chat-1",
			tools: [{ name: "powershell", count: 3, errors: 1 }],
		});
		const second = recordToolObservation(replaced, {
			chatId: "chat-2",
			tools: [
				{ name: "powershell", count: 4, errors: 2 },
				{ name: "pwsh", count: 1, errors: 0 },
			],
		});
		const withManual = addManualTool(second, "custom_tool");
		const withRemap = setToolRemap(withManual, "powershell", "pwsh");
		const withPermission = setToolPermission(withRemap, "powershell", "deny");

		expect(deriveToolCallsState(withPermission)).toEqual({
			totalCalls: 8,
			uniqueTools: 2,
			tools: [
				{
					name: "powershell",
					count: 7,
					errors: 3,
					manual: false,
					permission: "deny",
					remapTo: "pwsh",
				},
				{
					name: "pwsh",
					count: 1,
					errors: 0,
					manual: false,
					permission: null,
					remapTo: null,
				},
				{
					name: "custom_tool",
					count: 0,
					errors: 0,
					manual: true,
					permission: null,
					remapTo: null,
				},
			],
		});
	});

	it("clears remaps and permissions without removing observed tools", () => {
		const observed = recordToolObservation(emptyToolCallsData(), {
			chatId: "chat-1",
			tools: [{ name: "powershell", count: 2, errors: 0 }],
		});
		const remapped = setToolRemap(observed, "powershell", "pwsh");
		const permitted = setToolPermission(remapped, "powershell", "allow");
		const cleared = setToolPermission(
			setToolRemap(permitted, "powershell", null),
			"powershell",
			null,
		);

		expect(deriveToolCallsState(cleared).tools).toEqual([
			{
				name: "powershell",
				count: 2,
				errors: 0,
				manual: false,
				permission: null,
				remapTo: null,
			},
		]);
	});

	it("sanitizes persisted entries and ignores malformed counts", () => {
		const parsed = parseToolCallsData({
			manualTools: [" custom ", "custom", "", 4],
			remaps: { powershell: " pwsh ", read: "" },
			permissions: { powershell: "deny", read: "sometimes" },
			observations: {
				"chat-1": [
					{ name: " read ", count: 2, errors: 1 },
					{ name: "bad", count: -1, errors: Number.NaN },
				],
			},
		});

		expect(parsed).toEqual({
			manualTools: ["custom"],
			remaps: { powershell: "pwsh" },
			permissions: { powershell: "deny" },
			observations: { "chat-1": [{ name: "read", count: 2, errors: 1 }] },
		});
	});
});
