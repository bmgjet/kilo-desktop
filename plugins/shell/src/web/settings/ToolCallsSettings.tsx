import { useEffect, useState, type FormEvent } from "react";

import type { DomainObjectMethods } from "@kilo-desktop/kernel";
import { useDomainObject, useDomainObjectState } from "@kilo-desktop/kernel/web";
import {
	ToolCalls,
	type ToolCallEntry,
	type ToolCallsState,
	type ToolPermissionLevel,
} from "@kilo-desktop/plugin-core/contracts";
import { Button } from "@kilo-desktop/ui/components/button";
import { FieldError } from "@kilo-desktop/ui/components/field";
import { Input } from "@kilo-desktop/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@kilo-desktop/ui/components/select";
import { SettingsPageHeader } from "@kilo-desktop/ui/components/settings-page-header";
import { SUMMARY_CARD_SURFACE, SummaryCard } from "@kilo-desktop/ui/components/summary-card";

const EMPTY_STATE: ToolCallsState = { tools: [], totalCalls: 0, uniqueTools: 0 };
const selectState = (state: ToolCallsState) => state;
const PERMISSION_ITEMS = [
	{ value: "default", label: "Default" },
	{ value: "allow", label: "Allow" },
	{ value: "ask", label: "Ask" },
	{ value: "deny", label: "Deny" },
] as const;

type ToolCallsMethods = DomainObjectMethods<typeof ToolCalls>;

function errorText(reason: unknown): string {
	return reason instanceof Error && reason.message
		? reason.message
		: "Could not save tool call settings.";
}

function useToolCallsActions() {
	const toolCalls = useDomainObject(ToolCalls);
	const [pending, setPending] = useState(0);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!toolCalls) return;
		let active = true;
		toolCalls.methods.refresh(undefined).catch((reason: unknown) => {
			if (active) setError(errorText(reason));
		});
		return () => {
			active = false;
		};
	}, [toolCalls]);

	const run = async (action: (methods: ToolCallsMethods) => Promise<unknown>): Promise<boolean> => {
		if (!toolCalls) {
			setError("Tool Calls settings are unavailable.");
			return false;
		}
		setPending((count) => count + 1);
		setError(null);
		try {
			await action(toolCalls.methods);
			setPending((count) => count - 1);
			return true;
		} catch (reason) {
			setPending((count) => count - 1);
			setError(errorText(reason));
			return false;
		}
	};

	return { run, busy: pending > 0, error, available: toolCalls !== null };
}

export function ToolCallsSettings() {
	const state = useDomainObjectState(ToolCalls, selectState) ?? EMPTY_STATE;
	const actions = useToolCallsActions();
	const [name, setName] = useState("");

	const addTool = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const submitted = name.trim();
		if (!submitted) return;
		const added = await actions.run((methods) => methods.addTool({ name: submitted }));
		if (added) setName("");
	};

	return (
		<div className="flex min-w-0 flex-col gap-5" data-qa-id="tool-calls-settings">
			<SettingsPageHeader />
			<section className={SUMMARY_CARD_SURFACE} data-qa-id="tool-calls-stats">
				<SummaryCard.Row>
					<SummaryCard.Content>
						<SummaryCard.Title>Observed tool usage</SummaryCard.Title>
						<SummaryCard.Description>
							{state.totalCalls} total calls across {state.uniqueTools} unique tools
						</SummaryCard.Description>
					</SummaryCard.Content>
				</SummaryCard.Row>
			</section>

			<form className="flex min-w-0 items-end gap-2" onSubmit={(event) => void addTool(event)}>
				<label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
					Add a tool manually
					<Input
						value={name}
						onChange={(event) => setName(event.target.value)}
						placeholder="Tool name"
						disabled={actions.busy || !actions.available}
						data-qa-id="tool-calls-add-name"
					/>
				</label>
				<Button
					type="submit"
					variant="secondary"
					disabled={actions.busy || !actions.available || !name.trim()}
					data-qa-id="tool-calls-add-submit"
				>
					Add tool
				</Button>
			</form>

			{actions.error ? <FieldError>{actions.error}</FieldError> : null}

			<section className={SUMMARY_CARD_SURFACE} data-qa-id="tool-calls-list">
				{!actions.available ? (
					<p className="text-muted-foreground p-4 text-sm">Tool Calls settings are unavailable.</p>
				) : state.tools.length === 0 ? (
					<p className="text-muted-foreground p-4 text-sm">
						No tools have been observed yet. Tools are added automatically when sessions are viewed,
						or add one manually above.
					</p>
				) : (
					state.tools.map((tool) => (
						<ToolCallRow
							key={tool.name}
							tool={tool}
							busy={actions.busy}
							onPermission={(toolName, permission) =>
								void actions.run((methods) => methods.setPermission({ name: toolName, permission }))
							}
							onRemap={(toolName, remapTo) =>
								void actions.run((methods) => methods.setRemap({ name: toolName, remapTo }))
							}
						/>
					))
				)}
			</section>
		</div>
	);
}

function ToolCallRow({
	tool,
	busy,
	onPermission,
	onRemap,
}: {
	readonly tool: ToolCallEntry;
	readonly busy: boolean;
	readonly onPermission: (name: string, permission: ToolPermissionLevel | null) => void;
	readonly onRemap: (name: string, remapTo: string | null) => void;
}) {
	return (
		<SummaryCard.Row data-qa-id={`tool-calls-row-${tool.name}`}>
			<SummaryCard.Content>
				<SummaryCard.Title>
					<code>{tool.name}</code>
					{tool.manual ? <span className="text-muted-foreground ml-2 text-xs">Manual</span> : null}
				</SummaryCard.Title>
				<SummaryCard.Description>
					{tool.count} calls{tool.errors > 0 ? ` · ${tool.errors} errors` : ""}
				</SummaryCard.Description>
			</SummaryCard.Content>
			<SummaryCard.Actions className="flex-wrap">
				<Select
					items={PERMISSION_ITEMS}
					value={tool.permission ?? "default"}
					disabled={busy}
					onValueChange={(value) => {
						if (!value) return;
						onPermission(tool.name, value === "default" ? null : (value as ToolPermissionLevel));
					}}
				>
					<SelectTrigger
						variant="secondary"
						aria-label={`Permission for ${tool.name}`}
						data-qa-id={`tool-calls-permission-${tool.name}`}
					>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{PERMISSION_ITEMS.map((item) => (
							<SelectItem
								key={item.value}
								value={item.value}
								data-qa-id={`tool-calls-permission-${tool.name}-${item.value}`}
							>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<form
					key={`${tool.name}:${tool.remapTo ?? ""}`}
					className="flex items-center gap-1.5"
					onSubmit={(event) => {
						event.preventDefault();
						const value = new FormData(event.currentTarget).get("remap");
						const target = typeof value === "string" ? value.trim() : "";
						onRemap(tool.name, target || null);
					}}
				>
					<Input
						name="remap"
						defaultValue={tool.remapTo ?? ""}
						placeholder="Remap to…"
						aria-label={`Remap ${tool.name}`}
						disabled={busy}
						className="w-32"
						data-qa-id={`tool-calls-remap-${tool.name}`}
					/>
					<Button
						type="submit"
						size="sm"
						variant="secondary"
						disabled={busy}
						data-qa-id={`tool-calls-remap-save-${tool.name}`}
					>
						Save
					</Button>
				</form>
			</SummaryCard.Actions>
		</SummaryCard.Row>
	);
}
