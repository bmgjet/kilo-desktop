import { useAuiState } from "@assistant-ui/react";

import { useChatModelSelection } from "../selection/ChatModelSelectionContext";
import { extractContextTimeline, type ContextTimeline } from "./context-timeline";
import type { ThreadUsageMessage } from "./session-model-usage";

export type ContextTimelineView = ContextTimeline & {
	contextWindow: number;
};

export function useContextTimeline(): ContextTimelineView {
	const messages = useAuiState((state) => state.thread.messages as readonly ThreadUsageMessage[]);
	const { model, catalog } = useChatModelSelection();
	const contextWindow =
		catalog?.models.find(
			(entry) => entry.providerID === model?.providerID && entry.modelID === model?.modelID,
		)?.contextWindow ?? 0;
	const timeline = extractContextTimeline(messages, contextWindow);
	return { ...timeline, contextWindow };
}
