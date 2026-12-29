import { afterEach, describe, expect, it } from "vitest";

import { Chats, SessionInfo, ToolCalls } from "../../contracts";
import { bootAgent, cleanUpAgents, eventually } from "../../test/agent/boot";
import { desktopChat, FakeKiloChats } from "../../test/agent/fake-kilo-chats";
import { activateToolCalls } from "./index";
import { createFakeWorkStyleClient } from "../work-style/test-work-style-client";

afterEach(cleanUpAgents);

describe("kilo.core/tool-calls session accumulation", () => {
	it("learns tools from session stats and replaces counts on refresh", async () => {
		const chats = new FakeKiloChats();
		chats.chats = [desktopChat("ses_1")];
		chats.sessionMessagesById = {
			ses_1: [
				{
					info: { role: "assistant", time: { created: 1_000 } },
					parts: [
						{ type: "tool", tool: "read", state: { status: "completed" } },
						{ type: "tool", tool: "read", state: { status: "completed" } },
						{ type: "tool", tool: "bash", state: { status: "error" } },
					],
				},
			],
		};
		const booted = await bootAgent({ chats, waitForServer: true });
		await eventually(() => {
			expect(booted.coreSdk.domainObjects.get(Chats)?.getState().ready).toBe(true);
		});
		const config = createFakeWorkStyleClient();
		activateToolCalls(booted.coreSdk, { createClient: () => config.client });
		const toolCalls = booted.coreSdk.domainObjects.get(ToolCalls)!;

		await booted.coreSdk.domainObjects.get(SessionInfo)!.methods.chatStats({ chatId: "ses_1" });

		expect(toolCalls.getState()).toMatchObject({
			totalCalls: 3,
			uniqueTools: 2,
			tools: [
				{ name: "read", count: 2, errors: 0 },
				{ name: "bash", count: 1, errors: 1 },
			],
		});

		await toolCalls.methods.refresh(undefined);

		expect(toolCalls.getState().totalCalls).toBe(3);
		expect(toolCalls.getState().tools).toHaveLength(2);
	});
});
