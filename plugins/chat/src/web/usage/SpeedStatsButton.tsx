import { useState } from "react";
import { BrainIcon, CircleIcon, EyeIcon, PenLineIcon, WrenchIcon } from "lucide-react";

import { Dialog, DialogTrigger } from "@kilo-desktop/ui/components/dialog";
import { cn } from "@kilo-desktop/ui/lib/utils";

import { SpeedStatsDialog, speedStatusLabel } from "./SpeedStatsDialog";
import { ghostButton } from "./surfaces";
import type { ThreadUsageMessage } from "./session-model-usage";
import type { SpeedStatsData } from "./speed-stats";
import { useSpeedStats, useSpeedStatsForMessages } from "./use-speed-stats";

const STATUS_ICONS: Record<SpeedStatsData["status"], typeof CircleIcon> = {
	idle: CircleIcon,
	reading: EyeIcon,
	thinking: BrainIcon,
	writing: PenLineIcon,
	"tool-call": WrenchIcon,
};

export type SpeedStatsButtonProps = {
	messages?: readonly ThreadUsageMessage[];
	isRunning?: boolean;
	sessionId?: string;
};

export function SpeedStatsButton(props: SpeedStatsButtonProps) {
	if (props.messages !== undefined) {
		return <SpeedStatsButtonForMessages {...props} messages={props.messages} />;
	}
	return <MainSpeedStatsButton />;
}

function MainSpeedStatsButton() {
	const { visible, data } = useSpeedStats();
	return <SpeedStatsButtonView visible={visible} data={data} />;
}

function SpeedStatsButtonForMessages({
	messages,
	isRunning,
	sessionId,
}: SpeedStatsButtonProps & { messages: readonly ThreadUsageMessage[] }) {
	const { visible, data } = useSpeedStatsForMessages(messages, { isRunning, sessionId });
	return <SpeedStatsButtonView visible={visible} data={data} />;
}

function SpeedStatsButtonView({ visible, data }: { visible: boolean; data: SpeedStatsData }) {
	const [open, setOpen] = useState(false);
	if (!visible) return null;
	const Icon = STATUS_ICONS[data.status];
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<button
						type="button"
						aria-label="View speed statistics"
						title="View speed statistics"
						data-qa-id="kilo-speed-stats-trigger"
						data-status={data.status}
						className={cn(ghostButton, "h-7 shrink-0 gap-1.5 rounded-md px-2 text-xs")}
					/>
				}
			>
				<Icon className="size-3.5" aria-hidden />
				<span>{speedStatusLabel(data.status)}</span>
			</DialogTrigger>
			<SpeedStatsDialog data={data} />
		</Dialog>
	);
}
