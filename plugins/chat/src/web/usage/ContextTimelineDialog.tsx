import { useState } from "react";
import { ChartLineIcon } from "lucide-react";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@kilo-desktop/ui/components/dialog";
import { cn } from "@kilo-desktop/ui/lib/utils";

import { extractContextTimeline, type ContextTimelinePoint } from "./context-timeline";
import { formatCompactCount, type ThreadUsageMessage } from "./session-model-usage";
import { ghostButton } from "./surfaces";
import { useContextTimeline, type ContextTimelineView } from "./use-context-timeline";

const WIDTH = 800;
const HEIGHT = 200;
const LEFT = 58;
const RIGHT = 12;
const TOP = 16;
const BOTTOM = 34;
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;
const PLOT_BOTTOM = TOP + PLOT_HEIGHT;

function currentContextAt(points: readonly ContextTimelinePoint[]): number {
	return points.at(-1)?.contextUsed ?? 0;
}

function percentLabel(value: number, contextWindow: number): string | undefined {
	if (!(contextWindow > 0)) return undefined;
	return `${Math.round((value / contextWindow) * 100)}%`;
}

function Stat({
	label,
	value,
	detail,
	qa,
}: {
	label: string;
	value: string;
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

function ContextTimelineGraph({
	points,
	contextWindow,
	peakUsed,
}: {
	points: readonly ContextTimelinePoint[];
	contextWindow: number;
	peakUsed: number;
}) {
	const yMax = contextWindow > 0 ? contextWindow : Math.max(peakUsed, 1);
	const graphPoints = points.map((point, index) => {
		const x =
			points.length <= 1
				? LEFT + PLOT_WIDTH / 2
				: LEFT + (index / (points.length - 1)) * PLOT_WIDTH;
		const ratio = Math.max(0, Math.min(1, point.contextUsed / yMax));
		return { point, x, y: PLOT_BOTTOM - ratio * PLOT_HEIGHT };
	});
	const ticks = [0, 0.25, 0.5, 0.75, 1];
	const compactions = graphPoints.filter((entry) => entry.point.isCompaction);
	const first = graphPoints[0];
	const last = graphPoints.at(-1);

	return (
		<svg
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
			className="h-[200px] w-full"
			role="img"
			aria-label="Context window usage by model step"
			data-qa-id="kilo-context-timeline-graph"
		>
			<title>Context window usage by model step</title>
			<text
				x={12}
				y={TOP + PLOT_HEIGHT / 2}
				transform={`rotate(-90 12 ${TOP + PLOT_HEIGHT / 2})`}
				textAnchor="middle"
				className="fill-muted-foreground text-[10px]"
			>
				Context tokens
			</text>
			{ticks.map((tick) => {
				const y = PLOT_BOTTOM - tick * PLOT_HEIGHT;
				return (
					<g key={tick}>
						<line
							x1={LEFT}
							x2={WIDTH - RIGHT}
							y1={y}
							y2={y}
							className="stroke-border"
							strokeWidth={tick === 0 ? 1 : 0.5}
						/>
						<text
							x={LEFT - 8}
							y={y + 3}
							textAnchor="end"
							className="fill-muted-foreground text-[10px] tabular-nums"
						>
							{formatCompactCount(yMax * tick)}
						</text>
					</g>
				);
			})}
			<line
				x1={LEFT}
				x2={WIDTH - RIGHT}
				y1={PLOT_BOTTOM - 0.8 * PLOT_HEIGHT}
				y2={PLOT_BOTTOM - 0.8 * PLOT_HEIGHT}
				className="stroke-destructive/30"
				strokeDasharray="3 5"
			/>
			<text
				x={WIDTH - RIGHT}
				y={PLOT_BOTTOM - 0.8 * PLOT_HEIGHT - 4}
				textAnchor="end"
				className="fill-destructive/70 text-[10px]"
			>
				80%
			</text>
			{first && last ? (
				<>
					<text
						x={first.x}
						y={HEIGHT - 8}
						textAnchor={graphPoints.length === 1 ? "middle" : "start"}
						className="fill-muted-foreground text-[10px]"
					>
						Step {first.point.index + 1}
					</text>
					{graphPoints.length > 1 ? (
						<text
							x={last.x}
							y={HEIGHT - 8}
							textAnchor="end"
							className="fill-muted-foreground text-[10px]"
						>
							Step {last.point.index + 1}
						</text>
					) : null}
				</>
			) : null}
			{graphPoints.length > 1 ? (
				<polyline
					points={graphPoints.map((entry) => `${entry.x},${entry.y}`).join(" ")}
					fill="none"
					className="stroke-primary/25"
					strokeWidth={2}
					data-qa-id="kilo-context-timeline-line"
				/>
			) : null}
			{graphPoints.slice(1).map((current, index) => {
				const previous = graphPoints[index];
				if (!previous) return null;
				const high =
					current.point.contextUsed / yMax > 0.8 || previous.point.contextUsed / yMax > 0.8;
				return (
					<polyline
						key={`${current.point.index}-${current.point.stepId ?? "step"}`}
						points={`${previous.x},${previous.y} ${current.x},${current.y}`}
						fill="none"
						className={cn("stroke-2", high ? "stroke-destructive" : "stroke-primary")}
						strokeWidth={2}
						data-qa-id="kilo-context-timeline-segment"
					/>
				);
			})}
			{graphPoints.length === 1 && first ? (
				<circle
					cx={first.x}
					cy={first.y}
					r={4}
					className={cn("fill-primary", first.point.contextUsed / yMax > 0.8 && "fill-destructive")}
					data-qa-id="kilo-context-timeline-point"
				/>
			) : null}
			{compactions.map((entry, index) => {
				const labelX = Math.max(LEFT + 36, Math.min(WIDTH - RIGHT - 36, entry.x));
				const label = entry.point.compactionAuto ? "Auto compaction" : "Compaction";
				return (
					<g
						key={`${entry.point.index}-compaction`}
						data-qa-id="kilo-context-compaction-marker"
						data-compaction-auto={entry.point.compactionAuto === true ? "true" : "false"}
					>
						<title>{label}</title>
						<line
							x1={entry.x}
							x2={entry.x}
							y1={TOP}
							y2={PLOT_BOTTOM}
							className="stroke-destructive/60"
							strokeDasharray="4 4"
						/>
						<text
							x={labelX}
							y={TOP + 10 + (index % 2) * 12}
							textAnchor="middle"
							className="fill-destructive text-[10px]"
						>
							{label}
						</text>
					</g>
				);
			})}
			{graphPoints.length === 0 ? (
				<text
					x={LEFT + PLOT_WIDTH / 2}
					y={TOP + PLOT_HEIGHT / 2}
					textAnchor="middle"
					className="fill-muted-foreground text-xs"
				>
					No step usage is available yet.
				</text>
			) : null}
		</svg>
	);
}

export type ContextTimelineDialogProps = {
	messages?: readonly ThreadUsageMessage[];
	contextWindow?: number;
};

export function ContextTimelineDialog(props: ContextTimelineDialogProps) {
	if (props.messages !== undefined) {
		return <ContextTimelineDialogForMessages {...props} messages={props.messages} />;
	}
	return <MainContextTimelineDialog />;
}

function MainContextTimelineDialog() {
	const view = useContextTimeline();
	return <ContextTimelineDialogView {...view} />;
}

function ContextTimelineDialogForMessages({
	messages,
	contextWindow = 0,
}: ContextTimelineDialogProps & { messages: readonly ThreadUsageMessage[] }) {
	const timeline = extractContextTimeline(messages, contextWindow);
	return <ContextTimelineDialogView {...timeline} contextWindow={contextWindow} />;
}

function ContextTimelineDialogView({
	points,
	compactions,
	peakUsed,
	contextWindow,
}: ContextTimelineView) {
	const [open, setOpen] = useState(false);
	const currentUsed = currentContextAt(points);
	const totalSteps = points.filter((point) => !point.isCompaction).length;
	const autoCompactions = points.filter(
		(point) => point.isCompaction && point.compactionAuto === true,
	).length;
	const overflowCompactions = points.filter(
		(point) => point.isCompaction && point.compactionOverflow === true,
	).length;

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<button
						type="button"
						aria-label="View context timeline"
						title="View context timeline"
						data-qa-id="kilo-context-timeline-trigger"
						className={cn(ghostButton, "text-foreground size-7 shrink-0 rounded-md")}
					/>
				}
			>
				<ChartLineIcon className="size-4" aria-hidden />
			</DialogTrigger>
			<DialogContent className="sm:max-w-2xl" data-qa-id="kilo-context-timeline-dialog">
				<DialogHeader>
					<DialogTitle>Context window timeline</DialogTitle>
					<DialogDescription>
						Tokens in the context window after each model step, not cumulative session usage. Dashed
						markers show compaction events and the reduced context after compaction.
					</DialogDescription>
				</DialogHeader>
				<dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
					<Stat
						label="Current"
						value={percentLabel(currentUsed, contextWindow) ?? "—"}
						detail={
							contextWindow > 0
								? `${formatCompactCount(currentUsed)} / ${formatCompactCount(contextWindow)} context tokens`
								: `${formatCompactCount(currentUsed)} context tokens; window unknown`
						}
						qa="kilo-context-timeline-current"
					/>
					<Stat
						label="Peak"
						value={percentLabel(peakUsed, contextWindow) ?? "—"}
						detail={`${formatCompactCount(peakUsed)} context tokens`}
						qa="kilo-context-timeline-peak"
					/>
					<Stat
						label="Compactions"
						value={String(compactions)}
						detail={`${autoCompactions} auto · ${overflowCompactions} overflow`}
						qa="kilo-context-timeline-compactions"
					/>
					<Stat
						label="Steps"
						value={String(totalSteps)}
						detail="Recorded model steps"
						qa="kilo-context-timeline-steps"
					/>
				</dl>
				<ContextTimelineGraph points={points} contextWindow={contextWindow} peakUsed={peakUsed} />
				<p className="text-muted-foreground text-xs">
					{contextWindow > 0
						? `Context window: ${formatCompactCount(contextWindow)} tokens. Values above 80% are shown in red.`
						: "The context window is unknown; the graph uses the observed peak context occupancy as its scale."}
				</p>
			</DialogContent>
		</Dialog>
	);
}
