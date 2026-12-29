import type { ToolCallObservation, ToolCallsState, ToolPermissionLevel } from "../../contracts";

export interface ToolCallsData extends Record<string, unknown> {
	manualTools: string[];
	remaps: Record<string, string>;
	permissions: Record<string, ToolPermissionLevel>;
	observations: Record<string, ToolCallObservation["tools"]>;
}

const PERMISSION_LEVELS = new Set<ToolPermissionLevel>(["allow", "ask", "deny"]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizedName(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const name = value.trim();
	return name.length > 0 ? name : undefined;
}

function validCount(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function uniqueNames(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const names = new Set<string>();
	for (const entry of value) {
		const name = normalizedName(entry);
		if (name) names.add(name);
	}
	return [...names];
}

function stringRecord(value: unknown): Record<string, string> {
	if (!isRecord(value)) return {};
	const result: Record<string, string> = {};
	for (const [key, entry] of Object.entries(value)) {
		const name = normalizedName(key);
		const target = normalizedName(entry);
		if (name && target) result[name] = target;
	}
	return result;
}

function permissionRecord(value: unknown): Record<string, ToolPermissionLevel> {
	if (!isRecord(value)) return {};
	const result: Record<string, ToolPermissionLevel> = {};
	for (const [key, entry] of Object.entries(value)) {
		const name = normalizedName(key);
		if (name && typeof entry === "string" && PERMISSION_LEVELS.has(entry as ToolPermissionLevel)) {
			result[name] = entry as ToolPermissionLevel;
		}
	}
	return result;
}

function observationTools(value: unknown): ToolCallObservation["tools"] {
	if (!Array.isArray(value)) return [];
	const tools: ToolCallObservation["tools"] = [];
	for (const entry of value) {
		if (!isRecord(entry)) continue;
		const name = normalizedName(entry["name"]);
		const count = entry["count"];
		const errors = entry["errors"];
		if (name && validCount(count) && validCount(errors)) tools.push({ name, count, errors });
	}
	return tools;
}

export function emptyToolCallsData(): ToolCallsData {
	return { manualTools: [], remaps: {}, permissions: {}, observations: {} };
}

export function parseToolCallsData(raw: unknown): ToolCallsData {
	if (!isRecord(raw)) return emptyToolCallsData();
	const observations: ToolCallsData["observations"] = {};
	if (isRecord(raw["observations"])) {
		for (const [key, value] of Object.entries(raw["observations"])) {
			const chatId = normalizedName(key);
			if (chatId) observations[chatId] = observationTools(value);
		}
	}
	return {
		manualTools: uniqueNames(raw["manualTools"]),
		remaps: stringRecord(raw["remaps"]),
		permissions: permissionRecord(raw["permissions"]),
		observations,
	};
}

export function recordToolObservation(
	data: ToolCallsData,
	observation: ToolCallObservation,
): ToolCallsData {
	const chatId = normalizedName(observation.chatId);
	if (!chatId) return data;
	return {
		...data,
		observations: { ...data.observations, [chatId]: observationTools(observation.tools) },
	};
}

export function addManualTool(data: ToolCallsData, input: string): ToolCallsData {
	const name = normalizedName(input);
	if (!name) return data;
	if (data.manualTools.includes(name)) return data;
	return { ...data, manualTools: [...data.manualTools, name] };
}

export function setToolRemap(
	data: ToolCallsData,
	input: string,
	remapTo: string | null,
): ToolCallsData {
	const name = normalizedName(input);
	if (!name) return data;
	const remaps = { ...data.remaps };
	const target = remapTo === null ? undefined : normalizedName(remapTo);
	if (target) remaps[name] = target;
	else delete remaps[name];
	return { ...data, remaps };
}

export function setToolPermission(
	data: ToolCallsData,
	input: string,
	permission: ToolPermissionLevel | null,
): ToolCallsData {
	const name = normalizedName(input);
	if (!name) return data;
	const permissions = { ...data.permissions };
	if (permission === null) delete permissions[name];
	else if (PERMISSION_LEVELS.has(permission)) permissions[name] = permission;
	return { ...data, permissions };
}

export function deriveToolCallsState(data: ToolCallsData): ToolCallsState {
	const counts = new Map<string, { count: number; errors: number }>();
	for (const tools of Object.values(data.observations)) {
		for (const tool of tools) {
			const current = counts.get(tool.name) ?? { count: 0, errors: 0 };
			current.count += tool.count;
			current.errors += tool.errors;
			counts.set(tool.name, current);
		}
	}

	const names = new Set<string>([
		...data.manualTools,
		...Object.keys(data.remaps),
		...Object.keys(data.permissions),
	]);
	for (const name of counts.keys()) names.add(name);
	const manualTools = new Set(data.manualTools);
	const tools = [...names].map((name) => {
		const current = counts.get(name) ?? { count: 0, errors: 0 };
		return {
			name,
			count: current.count,
			errors: current.errors,
			manual: manualTools.has(name),
			permission: data.permissions[name] ?? null,
			remapTo: data.remaps[name] ?? null,
		};
	});
	tools.sort(
		(left, right) =>
			right.count - left.count || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0),
	);

	return {
		tools,
		totalCalls: tools.reduce((total, tool) => total + tool.count, 0),
		uniqueTools: tools.filter((tool) => tool.count > 0).length,
	};
}
