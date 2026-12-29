import { z } from "zod";

import { defineDomainObject, method } from "@kilo-desktop/kernel";

export const TOOL_PERMISSION_LEVELS = ["allow", "ask", "deny"] as const;
export type ToolPermissionLevel = (typeof TOOL_PERMISSION_LEVELS)[number];

export const toolCallEntrySchema = z.object({
	name: z.string().min(1),
	count: z.number().int().nonnegative(),
	errors: z.number().int().nonnegative(),
	manual: z.boolean(),
	permission: z.enum(TOOL_PERMISSION_LEVELS).nullable(),
	remapTo: z.string().min(1).nullable(),
});
export type ToolCallEntry = z.output<typeof toolCallEntrySchema>;

export const toolCallsStateSchema = z.object({
	tools: z.array(toolCallEntrySchema),
	totalCalls: z.number().int().nonnegative(),
	uniqueTools: z.number().int().nonnegative(),
});
export type ToolCallsState = z.output<typeof toolCallsStateSchema>;

export const toolCallObservationSchema = z.object({
	chatId: z.string().min(1),
	tools: z.array(
		z.object({
			name: z.string().min(1),
			count: z.number().int().nonnegative(),
			errors: z.number().int().nonnegative(),
		}),
	),
});
export type ToolCallObservation = z.output<typeof toolCallObservationSchema>;

const toolName = z.string().trim().min(1).max(200);
const remapTarget = z.string().trim().min(1).max(200);

export const ToolCalls = defineDomainObject({
	id: "kilo.core/tool-calls",
	home: "main",
	description:
		"Known agent tools, observed call statistics, remapping rules, and per-tool permission overrides.",
	state: toolCallsStateSchema,
	methods: {
		refresh: method(
			z.undefined(),
			z.object({
				observed: z.number().int().nonnegative(),
				failed: z.number().int().nonnegative(),
			}),
		),
		addTool: method(z.object({ name: toolName }), z.undefined()),
		setPermission: method(
			z.object({ name: toolName, permission: z.enum(TOOL_PERMISSION_LEVELS).nullable() }),
			z.undefined(),
		),
		setRemap: method(z.object({ name: toolName, remapTo: remapTarget.nullable() }), z.undefined()),
	},
});
