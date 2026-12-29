import { useState, type ReactNode } from "react";

import { Badge } from "@kilo-desktop/ui/components/badge";
import {
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@kilo-desktop/ui/components/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@kilo-desktop/ui/components/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kilo-desktop/ui/components/tabs";

import { formatCompactCount } from "./session-model-usage";
import type { SpeedStatsData } from "./speed-stats";

export function speedStatusLabel(status: SpeedStatsData["status"]): string {
	switch (status) {
		case "reading":
			return "Reading";
		case "thinking":
			return "Thinking";
		case "writing":
			return "Writing";
		case "tool-call":
			return "Tool call";
		default:
			return "Idle";
	}
}

function formatRate(value: number | null): string {
	if (value === null || !Number.isFinite(value)) return "—";
	return value >= 100 ? String(Math.round(value)) : value.toFixed(1);
}

function formatElapsed(value: number): string {
	if (value <= 0) return "—";
	if (value < 1_000) return `${Math.round(value)}ms`;
	return `${(value / 1_000).toFixed(2)}s`;
}

function Stat({
	label,
	value,
	detail,
	qa,
}: {
	label: string;
	value: ReactNode;
	detail: string;
	qa: string;
}) {
	return (
		<div data-qa-id={qa} className="bg-muted/20 rounded-lg border p-2.5">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="mt-1 text-lg font-medium tabular-nums">{value}</dd>
			<dd className="text-muted-foreground mt-0.5 text-xs tabular-nums">{detail}</dd>
		</div>
	);
}

type SpeedStatsScope = "session" | "subagents" | "combined";

const SCOPE_LABELS: Record<SpeedStatsScope, string> = {
	session: "current session only",
	subagents: "sub-agents only",
	combined: "current session + sub-agents",
};

function SpeedStatsPanel({ data, scopeLabel }: { data: SpeedStatsData; scopeLabel: string }) {
	const recentSteps = data.steps.slice(-10).reverse();
	return (
		<>
			<dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
				<Stat
					label="Current decode"
					value={formatRate(data.currentDecode)}
					detail={`tokens/sec · ${scopeLabel}`}
					qa="kilo-speed-stats-current-decode"
				/>
				<Stat
					label="Current prefill"
					value={formatRate(data.currentPrefill)}
					detail={`tokens/sec · ${scopeLabel}`}
					qa="kilo-speed-stats-current-prefill"
				/>
				<Stat
					label="Peak decode"
					value={formatRate(data.peakDecode)}
					detail={`tokens/sec · ${scopeLabel}`}
					qa="kilo-speed-stats-peak-decode"
				/>
				<Stat
					label="Peak prefill"
					value={formatRate(data.peakPrefill)}
					detail={`tokens/sec · ${scopeLabel}`}
					qa="kilo-speed-stats-peak-prefill"
				/>
				<Stat
					label="Average decode"
					value={formatRate(data.averageDecode)}
					detail={`tokens/sec · weighted average · ${scopeLabel}`}
					qa="kilo-speed-stats-average-decode"
				/>
				<Stat
					label="Average prefill"
					value={formatRate(data.averagePrefill ?? null)}
					detail={`tokens/sec · weighted average · ${scopeLabel}`}
					qa="kilo-speed-stats-average-prefill"
				/>
				<Stat
					label="Status"
					value={
						<Badge variant="secondary" data-qa-id="kilo-speed-stats-status-badge">
							{speedStatusLabel(data.status)}
						</Badge>
					}
					detail={`Agent activity · ${scopeLabel}`}
					qa="kilo-speed-stats-status"
				/>
			</dl>
			<div>
				<h3 className="mb-2 text-sm font-medium">Recent steps · {scopeLabel}</h3>
				<Table data-qa-id="kilo-speed-stats-history">
					<TableHeader>
						<TableRow>
							<TableHead>Step</TableHead>
							<TableHead>Decode</TableHead>
							<TableHead>Prefill</TableHead>
							<TableHead>Generated</TableHead>
							<TableHead>Input</TableHead>
							<TableHead>Elapsed</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{recentSteps.length === 0 ? (
							<TableRow>
								<TableCell colSpan={6} className="text-muted-foreground text-center">
									No completed steps yet.
								</TableCell>
							</TableRow>
						) : (
							recentSteps.map((step) => (
								<TableRow
									key={`${step.index}-${step.timestamp}`}
									data-qa-id="kilo-speed-stats-step"
								>
									<TableCell>{step.index + 1}</TableCell>
									<TableCell className="tabular-nums">
										{formatRate(step.decodeTokensPerSecond)}
									</TableCell>
									<TableCell className="tabular-nums">
										{formatRate(step.prefillTokensPerSecond)}
									</TableCell>
									<TableCell className="tabular-nums">
										{formatCompactCount(step.generatedTokens)}
									</TableCell>
									<TableCell className="tabular-nums">
										{formatCompactCount(step.inputTokens)}
									</TableCell>
									<TableCell className="tabular-nums">{formatElapsed(step.elapsedMs)}</TableCell>
								</TableRow>
							))
						)}
					</TableBody>
				</Table>
			</div>
		</>
	);
}

export function SpeedStatsDialog({ data }: { data: SpeedStatsData }) {
	const [scope, setScope] = useState<SpeedStatsScope>("combined");
	const hasBreakdown = data.breakdown !== undefined;
	const selected = data.breakdown?.[scope] ?? data;
	const scopeLabel = hasBreakdown ? SCOPE_LABELS[scope] : "supplied transcript";
	return (
		<DialogContent className="sm:max-w-2xl" data-qa-id="kilo-speed-stats-dialog">
			<DialogHeader>
				<DialogTitle>Speed statistics</DialogTitle>
				<DialogDescription>
					Live decode is estimated from streamed output. Completed steps use provider metrics when
					available; prefill is derived from input tokens and elapsed time when needed.
				</DialogDescription>
			</DialogHeader>
			{hasBreakdown ? (
				<Tabs
					value={scope}
					onValueChange={(value) => setScope(value as SpeedStatsScope)}
					data-qa-id="kilo-speed-stats-scope-tabs"
				>
					<TabsList aria-label="Speed statistics scope" className="w-full">
						<TabsTrigger value="session" data-qa-id="kilo-speed-stats-tab-session">
							Current session only
						</TabsTrigger>
						<TabsTrigger value="subagents" data-qa-id="kilo-speed-stats-tab-subagents">
							Sub-agents only
						</TabsTrigger>
						<TabsTrigger value="combined" data-qa-id="kilo-speed-stats-tab-combined">
							Combined (session + sub-agents)
						</TabsTrigger>
					</TabsList>
					<TabsContent
						value={scope}
						className="mt-3"
						data-qa-id="kilo-speed-stats-scope-panel"
						data-scope={scope}
					>
						<SpeedStatsPanel data={selected} scopeLabel={scopeLabel} />
					</TabsContent>
				</Tabs>
			) : (
				<SpeedStatsPanel data={selected} scopeLabel={scopeLabel} />
			)}
		</DialogContent>
	);
}
