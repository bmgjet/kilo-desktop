import { describe, expect, it } from "vitest";

import { createFakeWorkStyleClient } from "../work-style/test-work-style-client";
import { readScalarPermissions, writeToolPermission } from "./permissions";

describe("tool call permissions", () => {
	it("writes a scalar permission to the global config and reloads instances", async () => {
		const fake = createFakeWorkStyleClient();

		await writeToolPermission(fake.client, "powershell", "allow");

		expect(fake.permission).toEqual({ powershell: "allow" });
		expect(fake.calls).toEqual(["read", "update", "dispose"]);
		expect(readScalarPermissions(fake.permission)).toEqual({ powershell: "allow" });
	});

	it("preserves pattern-specific rules when setting a tool default", async () => {
		const fake = createFakeWorkStyleClient({ bash: { "*": "ask", "*.env": "deny" } });

		await writeToolPermission(fake.client, "bash", "allow");

		expect(fake.permission?.bash).toEqual({ "*": "allow", "*.env": "deny" });
		expect(readScalarPermissions(fake.permission)).toEqual({ bash: "allow" });
	});

	it("clears only the wildcard default when pattern rules exist", async () => {
		const fake = createFakeWorkStyleClient({ bash: { "*": "ask", "*.env": "deny" } });

		await writeToolPermission(fake.client, "bash", null);

		expect(fake.permission?.bash).toEqual({ "*.env": "deny" });
		expect(readScalarPermissions(fake.permission)).toEqual({});
	});

	it("clears a tool rule with the config delete sentinel", async () => {
		const fake = createFakeWorkStyleClient({ powershell: "deny", read: "allow" });

		await writeToolPermission(fake.client, "powershell", null);

		expect(fake.permission).toEqual({ read: "allow" });
	});
});
