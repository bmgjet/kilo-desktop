import {
	OpenCodeThreadController,
	type OpencodeClient,
	type OpenCodeServerMessage,
} from "@assistant-ui/react-opencode";
import { describe, expect, it, vi } from "vitest";

const message = (id: string, created: number): OpenCodeServerMessage =>
	({
		id,
		info: {
			id,
			role: "assistant",
			sessionID: "ses_1",
			time: { created },
			finish: "stop",
		},
		parts: [],
	}) as never;

const page = (messages: OpenCodeServerMessage[], cursor?: string) => ({
	data: messages,
	response: {
		headers: {
			get: (name: string) => (name === "X-Next-Cursor" ? (cursor ?? null) : null),
		},
	},
});

function setup() {
	const messages = vi.fn().mockImplementation(async ({ before }: { before?: string }) => {
		if (!before) return page([message("msg_3", 3)], "cursor_1");
		if (before === "cursor_1") return page([message("msg_1", 1), message("msg_2", 2)], "cursor_2");
		return page([message("msg_0", 0)]);
	});
	const client = {
		session: {
			get: vi.fn().mockResolvedValue({ data: { id: "ses_1" } }),
			messages,
			status: vi.fn().mockResolvedValue({ data: {} }),
		},
		permission: { list: vi.fn().mockResolvedValue({ data: [] }) },
		question: { list: vi.fn().mockResolvedValue({ data: [] }) },
	} as never as OpencodeClient;
	const controller = new OpenCodeThreadController(
		client,
		() => ({ subscribe: () => () => {} }),
		"ses_1",
	);
	return { controller, messages };
}

describe("OpenCodeThreadController older history", () => {
	it("loads older pages incrementally without presenting a partial history as complete", async () => {
		const { controller, messages } = setup();

		await controller.load();
		expect(controller.getState().olderHistory).toEqual({ type: "loading" });

		await vi.waitFor(() =>
			expect(controller.getState().olderHistory).toEqual({ type: "complete" }),
		);
		expect(controller.getState().messageOrder).toEqual(["msg_0", "msg_1", "msg_2", "msg_3"]);
		expect(messages).toHaveBeenCalledTimes(3);
		expect(messages.mock.calls.slice(1).map(([request]) => request.limit)).toEqual([500, 500]);
	});
});
