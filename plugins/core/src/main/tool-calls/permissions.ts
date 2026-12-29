import type { ToolPermissionLevel } from "../../contracts";
import type { KiloWorkStyleClient } from "../work-style";
import type { PermissionConfig } from "../work-style/work-style-presets";

const PERMISSION_LEVELS = new Set<ToolPermissionLevel>(["allow", "ask", "deny"]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readScalarPermissions(
	permission: PermissionConfig | undefined,
): Record<string, ToolPermissionLevel> {
	const result: Record<string, ToolPermissionLevel> = {};
	for (const [name, rule] of Object.entries(permission ?? {})) {
		const level = isRecord(rule) ? rule["*"] : rule;
		if (typeof level === "string" && PERMISSION_LEVELS.has(level as ToolPermissionLevel)) {
			result[name] = level as ToolPermissionLevel;
		}
	}
	return result;
}

export async function writeToolPermission(
	client: KiloWorkStyleClient,
	name: string,
	permission: ToolPermissionLevel | null,
): Promise<void> {
	const current = await client.readGlobalPermission();
	const existing = current?.[name];
	let rule: PermissionConfig[string];
	if (permission === null && isRecord(existing)) rule = { ...existing, "*": null };
	else if (permission === null) rule = null;
	else if (isRecord(existing)) rule = { ...existing, "*": permission };
	else rule = permission;
	const patch: PermissionConfig = { [name]: rule };
	await client.updateGlobalConfig({ permission: patch });
	await client.disposeInstances();
}
