import { useAuiState } from "@assistant-ui/react";
import type { OpenCodeThreadState } from "@assistant-ui/react-opencode";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useDomainObject } from "@kilo-desktop/kernel/web";
import { SessionInfo } from "@kilo-desktop/plugin-core/contracts";

import { useOpenCodeExtrasSlice } from "../runtime/use-optional-opencode-runtime-extras";
import { walkSessionTree } from "../subagents/subagent-state";
import { resolveServerSessionId, type ThreadUsageMessage } from "./session-model-usage";
import {
	advanceLiveDecode,
	createSpeedStatsBreakdown,
	createSpeedStatsData,
	dedupeThreadMessages,
	liveDecodeInput,
	liveDecodeRate,
	peaksFromSteps,
	type LiveDecodeSample,
	type ObservedPeaks,
	type SpeedStatsData,
} from "./speed-stats";

const LIVE_RATE_INTERVAL_MS = 250;
const EMPTY_PEAKS: ObservedPeaks = { decode: 0, prefill: 0 };

function rawThreadMessages(state: OpenCodeThreadState): ThreadUsageMessage[] {
	const messages: ThreadUsageMessage[] = [];
	for (const id of state.messageOrder) {
		const message = state.messagesById[id];
		const role = message?.info?.role;
		if (!message || !role) continue;
		const messageSessionId = (message.info as { sessionID?: string } | undefined)?.sessionID;
		if (messageSessionId && messageSessionId !== state.sessionId) continue;
		messages.push({
			id: message.id,
			role,
			metadata: {
				custom: { opencode: { parts: message.parts, originalMessage: message.info } },
			},
		});
	}
	return dedupeThreadMessages(messages);
}

function openCodeStateIsRunning(state: OpenCodeThreadState): boolean {
	return (
		state.runState.type === "streaming" ||
		state.runState.type === "cancelling" ||
		state.runState.type === "reverting" ||
		state.sessionStatus?.type === "busy" ||
		state.sessionStatus?.type === "retry"
	);
}

function rawSessionTreeMessages(
	root: OpenCodeThreadState,
	isRunning: boolean,
): {
	session: ThreadUsageMessage[];
	subagents: ThreadUsageMessage[];
	hasSubagents: boolean;
	subagentRunning: boolean;
	combinedRunning: boolean;
} {
	const entries = Array.from(walkSessionTree(root));
	const session = rawThreadMessages(root);
	const subagents = dedupeThreadMessages(
		entries.slice(1).flatMap(({ state }) => rawThreadMessages(state)),
	);
	const subagentRunning = entries.slice(1).some(({ state }) => openCodeStateIsRunning(state));
	return {
		session,
		subagents,
		hasSubagents: entries.length > 1,
		subagentRunning,
		combinedRunning: isRunning || subagentRunning,
	};
}

function speedStatsQueryKey(sessionID: string) {
	return ["kilo.chat", "speed-stats", sessionID] as const;
}

type SpeedStatsSource = {
	messages: readonly ThreadUsageMessage[];
	subagentMessages?: readonly ThreadUsageMessage[] | undefined;
	isRunning: boolean;
	subagentRunning?: boolean | undefined;
	combinedRunning?: boolean | undefined;
	sessionID: string | undefined;
	isDraft: boolean;
};

function useSpeedStatsForSource({
	messages,
	subagentMessages,
	isRunning,
	subagentRunning,
	combinedRunning,
	sessionID,
	isDraft,
}: SpeedStatsSource): {
	visible: boolean;
	data: SpeedStatsData;
} {
	const sessionInfo = useDomainObject(SessionInfo);
	const queryClient = useQueryClient();
	const liveInput = liveDecodeInput(messages);

	const statsQuery = useQuery({
		queryKey: [...speedStatsQueryKey(sessionID ?? ""), liveInput.messageId ?? "", isRunning],
		queryFn: async () => {
			if (!sessionInfo || !sessionID) return undefined;
			return sessionInfo.methods.chatStats({ chatId: sessionID });
		},
		enabled: !isDraft && sessionInfo !== null && sessionID !== undefined,
		retry: false,
		refetchOnWindowFocus: false,
	});

	useEffect(() => {
		if (!sessionInfo || !sessionID) return;
		return sessionInfo.on("updated", ({ chatId }) => {
			if (chatId !== sessionID) return;
			void queryClient.invalidateQueries({ queryKey: speedStatsQueryKey(sessionID) });
		});
	}, [queryClient, sessionID, sessionInfo]);

	const liveRef = useRef<{ sessionID: string | undefined; sample: LiveDecodeSample | null }>({
		sessionID,
		sample: null,
	});
	const [liveState, setLiveState] = useState<{
		sessionID: string | undefined;
		rate: number | null;
	}>({ sessionID, rate: null });
	const liveRate = liveState.sessionID === sessionID ? liveState.rate : null;

	useEffect(() => {
		const previous = liveRef.current.sessionID === sessionID ? liveRef.current.sample : null;
		const next = advanceLiveDecode(
			previous,
			liveInput.messageId,
			liveInput.contentLength,
			isRunning,
			Date.now(),
		);
		liveRef.current = { sessionID, sample: next.sample };
		setLiveState((current) => {
			if (current.sessionID === sessionID && current.rate === next.tokensPerSecond) return current;
			return { sessionID, rate: next.tokensPerSecond };
		});
		if (!isRunning || !next.sample) return;

		const interval = window.setInterval(() => {
			const current = liveRef.current;
			if (current.sessionID !== sessionID || !current.sample) return;
			const rate = liveDecodeRate(current.sample, Date.now());
			setLiveState((state) => {
				if (state.sessionID === sessionID && state.rate === rate) return state;
				return { sessionID, rate };
			});
		}, LIVE_RATE_INTERVAL_MS);
		return () => window.clearInterval(interval);
	}, [isRunning, liveInput.contentLength, liveInput.messageId, sessionID]);

	const [peakState, setPeakState] = useState<{
		sessionID: string | undefined;
		peaks: ObservedPeaks;
	}>({ sessionID, peaks: EMPTY_PEAKS });
	const peaksRef = useRef(peakState);
	const trackedPeaks = peakState.sessionID === sessionID ? peakState.peaks : EMPTY_PEAKS;
	const sessionOptions = {
		averageDecode: statsQuery.data?.speed.average?.tokensPerSecond ?? null,
		lastStepDecode: statsQuery.data?.speed.lastStep?.tokensPerSecond ?? null,
		liveDecode: liveRate,
		peakDecode: trackedPeaks.decode,
		peakPrefill: trackedPeaks.prefill,
	};
	const data =
		subagentMessages === undefined
			? createSpeedStatsData(messages, isRunning, sessionOptions)
			: createSpeedStatsBreakdown(messages, subagentMessages, isRunning, {
					session: sessionOptions,
					combined: {
						peakDecode: trackedPeaks.decode,
						peakPrefill: trackedPeaks.prefill,
					},
					running: {
						session: isRunning,
						subagents: subagentRunning ?? false,
						combined: combinedRunning ?? isRunning,
					},
				});
	const observed = peaksFromSteps(data.steps);

	useEffect(() => {
		const previous =
			peaksRef.current.sessionID === sessionID ? peaksRef.current.peaks : EMPTY_PEAKS;
		const next = {
			decode: Math.max(previous.decode, observed.decode, data.currentDecode ?? 0),
			prefill: Math.max(previous.prefill, observed.prefill, data.currentPrefill ?? 0),
		};
		peaksRef.current = { sessionID, peaks: next };
		setPeakState((current) => {
			if (
				current.sessionID === sessionID &&
				current.peaks.decode === next.decode &&
				current.peaks.prefill === next.prefill
			) {
				return current;
			}
			return { sessionID, peaks: next };
		});
	}, [data.currentDecode, data.currentPrefill, observed.decode, observed.prefill, sessionID]);

	return { visible: !isDraft, data };
}

export function useSpeedStatsForMessages(
	messages: readonly ThreadUsageMessage[],
	options: { isRunning?: boolean | undefined; sessionId?: string | undefined } = {},
): { visible: boolean; data: SpeedStatsData } {
	return useSpeedStatsForSource({
		messages,
		isRunning: options.isRunning ?? false,
		sessionID: options.sessionId,
		isDraft: false,
	});
}

export function useSpeedStats(): { visible: boolean; data: SpeedStatsData } {
	const projectedMessages = useAuiState(
		(state) => state.thread.messages as readonly ThreadUsageMessage[],
	);
	const isDraft = useAuiState(
		(state) => state.thread.messages.length === 0 && state.threadListItem.status === "new",
	);
	const remoteId = useAuiState((state) => state.threadListItem.remoteId);
	const threadId = useAuiState((state) => state.threadListItem.id);
	const isRunning = useAuiState((state) => state.thread.isRunning);
	const openCodeState = useOpenCodeExtrasSlice((extras) => extras.state);

	const tree = openCodeState ? rawSessionTreeMessages(openCodeState, isRunning) : undefined;
	const messages = tree?.session ?? projectedMessages;
	const sessionID = resolveServerSessionId({
		sessionId: openCodeState?.sessionId,
		remoteId,
		threadId,
	});

	return useSpeedStatsForSource({
		messages,
		subagentMessages: tree?.hasSubagents ? tree.subagents : undefined,
		subagentRunning: tree?.subagentRunning,
		combinedRunning: tree?.combinedRunning,
		isRunning,
		sessionID,
		isDraft,
	});
}
