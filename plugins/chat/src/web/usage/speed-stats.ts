import type { ThreadUsageMessage } from "./session-model-usage";

export interface StepSpeed {
	index: number;
	decodeTokensPerSecond: number | null;
	prefillTokensPerSecond: number | null;
	generatedTokens: number;
	inputTokens: number;
	elapsedMs: number;
	timestamp: number;
}

export interface SpeedStatsData {
	currentDecode: number | null;
	currentPrefill: number | null;
	peakDecode: number;
	peakPrefill: number;
	averageDecode: number | null;
	averagePrefill?: number | null;
	status: "idle" | "reading" | "thinking" | "writing" | "tool-call";
	steps: StepSpeed[];
	breakdown?: SpeedStatsBreakdown;
}

export interface SpeedStatsBreakdown {
	session: SpeedStatsData;
	subagents: SpeedStatsData;
	combined: SpeedStatsData;
}

export interface SpeedStatsOptions {
	averageDecode?: number | null;
	averagePrefill?: number | null;
	lastStepDecode?: number | null;
	liveDecode?: number | null;
	peakDecode?: number;
	peakPrefill?: number;
}

export interface SpeedStatsBreakdownOptions {
	session?: SpeedStatsOptions;
	subagents?: SpeedStatsOptions;
	combined?: SpeedStatsOptions;
	running?: {
		session?: boolean;
		subagents?: boolean;
		combined?: boolean;
	};
}

export interface ObservedPeaks {
	decode: number;
	prefill: number;
}

export interface LiveDecodeInput {
	messageId: string | undefined;
	contentLength: number;
}

export interface LiveDecodeSample {
	messageId: string;
	startedAt: number;
	baselineLength: number;
	contentLength: number;
}

export interface LiveDecodeStep {
	sample: LiveDecodeSample | null;
	tokensPerSecond: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: undefined;
}

const EMPTY_SOURCE: Record<string, unknown> = {};

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function nonNegative(value: unknown): number {
	const number = finiteNumber(value);
	return number !== undefined && number > 0 ? number : 0;
}

function speed(value: unknown): number | null {
	const number = finiteNumber(value);
	return number !== undefined && number >= 0 ? number : null;
}

function rateFromTokens(tokens: number, elapsedMs: number): number | null {
	if (tokens <= 0 || elapsedMs <= 0) return null;
	return tokens / (elapsedMs / 1_000);
}

function rawParts(message: ThreadUsageMessage): unknown {
	const custom = message.metadata?.custom as { opencode?: { parts?: unknown } } | undefined;
	return custom?.opencode?.parts;
}

function projectedParts(message: ThreadUsageMessage): unknown[] {
	if (message.parts && message.parts.length > 0) return [...message.parts];
	return [...(message.content ?? [])];
}

function partsForMessage(message: ThreadUsageMessage): unknown[] {
	const raw = rawParts(message);
	if (Array.isArray(raw) && raw.length > 0) return raw;
	return projectedParts(message);
}

function sourceForPart(part: unknown): Record<string, unknown> {
	const record = asRecord(part);
	if (!record) return {};
	const data = asRecord(record.data);
	const nested = asRecord(record.part);
	return { ...record, ...data, ...nested };
}

function partType(part: unknown): string | undefined {
	const record = asRecord(part);
	const source = sourceForPart(part);
	if (record?.type === "data" && typeof source.type === "string" && source.type !== "data") {
		return source.type;
	}
	if (typeof record?.type === "string") return record.type;
	return typeof source.type === "string" ? source.type : undefined;
}

function isStepFinishPart(part: unknown): boolean {
	const record = asRecord(part);
	const source = sourceForPart(part);
	const type = partType(part);
	return (
		type === "step-finish" ||
		type === "opencode-step-finish" ||
		source.type === "step-finish" ||
		source.type === "opencode-step-finish" ||
		(record?.type === "data" && record.name === "opencode-step-finish") ||
		(source.type === "data" && source.name === "opencode-step-finish")
	);
}

function isToolPart(part: unknown): boolean {
	const record = asRecord(part);
	const source = sourceForPart(part);
	const type = partType(part);
	return (
		type === "tool" ||
		type === "tool-call" ||
		(record?.type === "data" && record.name === "tool-call") ||
		(source.type === "data" && source.name === "tool-call")
	);
}

function isReasoningPart(part: unknown): boolean {
	const type = partType(part);
	return type === "reasoning" || type === "opencode-reasoning";
}

function isTextPart(part: unknown): boolean {
	const type = partType(part);
	return type === "text" || type === "opencode-text";
}

function partStatus(part: unknown): string | undefined {
	const source = sourceForPart(part);
	const state = asRecord(source.state);
	if (typeof state?.status === "string") return state.status;
	const status = asRecord(source.status);
	if (typeof status?.type === "string") return status.type;
	if (typeof status?.status === "string") return status.status;
	if (typeof source.status === "string") return source.status;
	return undefined;
}

function isRunningPart(part: unknown): boolean {
	const status = partStatus(part);
	if (status === "running" || status === "pending") return true;
	const source = sourceForPart(part);
	const timing = asRecord(source.timing);
	return timing !== undefined && timing.completedAt === undefined;
}

function isRunningTool(part: unknown): boolean {
	return isToolPart(part) && isRunningPart(part);
}

function hasTextContent(part: unknown): boolean {
	const source = sourceForPart(part);
	return typeof source.text === "string" ? source.text.length > 0 : isRunningPart(part);
}

function activeParts(parts: readonly unknown[]): unknown[] {
	const active: unknown[] = [];
	for (let index = parts.length - 1; index >= 0; index -= 1) {
		const part = parts[index];
		if (isStepFinishPart(part)) break;
		active.unshift(part);
	}
	return active;
}

function latestAssistantMessage(
	messages: readonly ThreadUsageMessage[],
): ThreadUsageMessage | undefined {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		if (messages[index]?.role === "assistant") return messages[index];
	}
	return undefined;
}

function elapsedFromSource(source: Record<string, unknown>): number {
	const elapsedMs = finiteNumber(source.elapsedMs);
	if (elapsedMs !== undefined && elapsedMs > 0) return elapsedMs;
	const timing = asRecord(source.timing);
	const timingElapsed = finiteNumber(timing?.elapsedMs);
	if (timingElapsed !== undefined && timingElapsed > 0) return timingElapsed;
	const time = asRecord(source.time);
	const elapsed = finiteNumber(time?.elapsed);
	if (elapsed !== undefined && elapsed > 0) return elapsed;
	const start = finiteNumber(time?.start);
	const end = finiteNumber(time?.end);
	if (start !== undefined && end !== undefined && end > start) return end - start;
	const created = finiteNumber(time?.created);
	const completed = finiteNumber(time?.completed);
	if (created !== undefined && completed !== undefined && completed > created) {
		return completed - created;
	}
	return 0;
}

function timestampFromSource(source: Record<string, unknown>): number {
	const time = asRecord(source.time);
	return (
		finiteNumber(time?.end) ??
		finiteNumber(time?.completed) ??
		finiteNumber(time?.start) ??
		finiteNumber(time?.created) ??
		finiteNumber(source.timestamp) ??
		0
	);
}

function originalMessageSource(message: ThreadUsageMessage): Record<string, unknown> {
	const metadata = asRecord(message.metadata);
	const custom = asRecord(metadata?.custom);
	const opencode = asRecord(custom?.opencode);
	return asRecord(opencode?.originalMessage) ?? EMPTY_SOURCE;
}

function elapsedForMessage(message: ThreadUsageMessage, source: Record<string, unknown>): number {
	const elapsed = elapsedFromSource(source);
	if (elapsed > 0) return elapsed;
	const originalElapsed = elapsedFromSource(originalMessageSource(message));
	if (originalElapsed > 0) return originalElapsed;
	return elapsedFromSource(asRecord(asRecord(message.metadata)?.timing) ?? EMPTY_SOURCE);
}

function timestampForMessage(message: ThreadUsageMessage, source: Record<string, unknown>): number {
	const timestamp = timestampFromSource(source);
	if (timestamp > 0) return timestamp;
	const originalTimestamp = timestampFromSource(originalMessageSource(message));
	if (originalTimestamp > 0) return originalTimestamp;
	return timestampFromSource(asRecord(asRecord(message.metadata)?.timing) ?? EMPTY_SOURCE);
}

function messageKey(message: ThreadUsageMessage): string | undefined {
	return typeof message.id === "string" && message.id.length > 0
		? `message:${message.id}`
		: undefined;
}

function partKey(part: unknown): string | undefined {
	const source = sourceForPart(part);
	if (typeof source.id !== "string" || source.id.length === 0) return undefined;
	if (typeof source.messageID === "string") return `part:${source.messageID}:${source.id}`;
	if (typeof source.sessionID === "string") return `part:${source.sessionID}:${source.id}`;
	return undefined;
}

export function dedupeThreadMessages(
	messages: readonly ThreadUsageMessage[],
): ThreadUsageMessage[] {
	const result: ThreadUsageMessage[] = [];
	const keys = new Set<string>();
	const objects = new Set<ThreadUsageMessage>();
	for (const message of messages) {
		if (objects.has(message)) continue;
		const key = messageKey(message);
		if (key !== undefined && keys.has(key)) continue;
		objects.add(message);
		if (key !== undefined) keys.add(key);
		result.push(message);
	}
	return result;
}

export function liveDecodeInput(messages: readonly ThreadUsageMessage[]): LiveDecodeInput {
	const latest = latestAssistantMessage(messages);
	if (!latest) return { messageId: undefined, contentLength: 0 };
	let contentLength = 0;
	for (const part of partsForMessage(latest)) {
		if (!isTextPart(part) && !isReasoningPart(part)) continue;
		const text = sourceForPart(part).text;
		if (typeof text === "string") contentLength += text.length;
	}
	return { messageId: latest.id, contentLength };
}

export function liveDecodeRate(sample: LiveDecodeSample, now: number): number | null {
	const generatedLength = Math.max(0, sample.contentLength - sample.baselineLength);
	const elapsedMs = now - sample.startedAt;
	if (generatedLength <= 0 || elapsedMs <= 0) return null;
	return Math.ceil(generatedLength / 4) / (elapsedMs / 1_000);
}

export function advanceLiveDecode(
	previous: LiveDecodeSample | null,
	messageId: string | undefined,
	contentLength: number,
	isRunning: boolean,
	now: number,
): LiveDecodeStep {
	if (!isRunning || messageId === undefined) return { sample: null, tokensPerSecond: null };
	const length =
		finiteNumber(contentLength) !== undefined && contentLength >= 0 ? contentLength : 0;
	if (previous?.messageId !== messageId || length < previous.contentLength) {
		return {
			sample: { messageId, startedAt: now, baselineLength: length, contentLength: length },
			tokensPerSecond: null,
		};
	}
	const sample = { ...previous, contentLength: length };
	return { sample, tokensPerSecond: liveDecodeRate(sample, now) };
}

export function extractStepSpeeds(messages: readonly ThreadUsageMessage[]): StepSpeed[] {
	const steps: StepSpeed[] = [];
	const seenParts = new Set<string>();
	const seenPartObjects = new Set<unknown>();
	for (const message of dedupeThreadMessages(messages)) {
		if (message.role !== "assistant") continue;
		for (const part of partsForMessage(message)) {
			if (!isStepFinishPart(part) || seenPartObjects.has(part)) continue;
			const key = partKey(part);
			if (key !== undefined && seenParts.has(key)) continue;
			seenPartObjects.add(part);
			if (key !== undefined) seenParts.add(key);
			const source = sourceForPart(part);
			const metrics = asRecord(source.metrics);
			const tokens = asRecord(source.tokens) ?? asRecord(source.usage);
			const inputTokens = nonNegative(tokens?.input ?? tokens?.inputTokens ?? source.inputTokens);
			const generatedTokens =
				nonNegative(tokens?.output ?? tokens?.outputTokens ?? source.outputTokens) +
				nonNegative(tokens?.reasoning ?? source.reasoningTokens);
			const elapsedMs = elapsedForMessage(message, source);
			steps.push({
				index: steps.length,
				decodeTokensPerSecond: speed(metrics?.generation),
				prefillTokensPerSecond: speed(metrics?.prompt) ?? rateFromTokens(inputTokens, elapsedMs),
				generatedTokens,
				inputTokens,
				elapsedMs,
				timestamp: timestampForMessage(message, source),
			});
		}
	}
	return steps;
}

export function liveDecodeTokensPerSecond(messages: readonly ThreadUsageMessage[]): number | null {
	const latest = latestAssistantMessage(messages);
	if (!latest) return null;
	const metadata = asRecord(latest.metadata);
	const timing = asRecord(metadata?.timing);
	return speed(timing?.tokensPerSecond);
}

export function averageDecodeFromSteps(steps: readonly StepSpeed[]): number | null {
	let generatedTokens = 0;
	let elapsedMs = 0;
	for (const step of steps) {
		if (step.elapsedMs <= 0) continue;
		generatedTokens += step.generatedTokens;
		elapsedMs += step.elapsedMs;
	}
	return elapsedMs > 0 ? generatedTokens / (elapsedMs / 1_000) : null;
}

export function averagePrefillFromSteps(steps: readonly StepSpeed[]): number | null {
	let weightedTokens = 0;
	let weightedElapsedMs = 0;
	for (const step of steps) {
		if (step.elapsedMs <= 0) continue;
		if (step.inputTokens > 0) {
			weightedTokens += step.inputTokens;
			weightedElapsedMs += step.elapsedMs;
		} else if (step.prefillTokensPerSecond !== null) {
			weightedTokens += (step.prefillTokensPerSecond * step.elapsedMs) / 1_000;
			weightedElapsedMs += step.elapsedMs;
		}
	}
	return weightedElapsedMs > 0 ? weightedTokens / (weightedElapsedMs / 1_000) : null;
}

export function peaksFromSteps(steps: readonly StepSpeed[]): ObservedPeaks {
	let decode = 0;
	let prefill = 0;
	for (const step of steps) {
		decode = Math.max(decode, step.decodeTokensPerSecond ?? 0);
		prefill = Math.max(prefill, step.prefillTokensPerSecond ?? 0);
	}
	return { decode, prefill };
}

export function detectStatus(
	messages: readonly ThreadUsageMessage[],
	isRunning: boolean,
): SpeedStatsData["status"] {
	if (!isRunning) return "idle";
	const latest = latestAssistantMessage(messages);
	if (!latest) return "thinking";
	const parts = partsForMessage(latest);
	const active = activeParts(parts);
	for (const part of active) {
		if (isRunningTool(part)) return "tool-call";
	}
	for (let index = active.length - 1; index >= 0; index -= 1) {
		const part = active[index];
		if (isReasoningPart(part) && hasTextContent(part)) return "thinking";
		if (isTextPart(part) && hasTextContent(part)) return "writing";
		if (isToolPart(part)) return "reading";
	}
	for (let index = parts.length - 1; index >= 0; index -= 1) {
		if (isRunningTool(parts[index])) return "tool-call";
	}
	return "thinking";
}

export function createSpeedStatsData(
	messages: readonly ThreadUsageMessage[],
	isRunning: boolean,
	options: SpeedStatsOptions = {},
): SpeedStatsData {
	const steps = extractStepSpeeds(messages)
		.sort((left, right) => left.timestamp - right.timestamp || left.index - right.index)
		.map((step, index) => ({ ...step, index }));
	const latest = steps.at(-1);
	const finalizedDecode = liveDecodeTokensPerSecond(messages);
	const currentDecode = isRunning
		? (options.liveDecode ??
			finalizedDecode ??
			latest?.decodeTokensPerSecond ??
			options.lastStepDecode ??
			null)
		: (latest?.decodeTokensPerSecond ?? options.lastStepDecode ?? finalizedDecode ?? null);
	const currentPrefill = latest?.prefillTokensPerSecond ?? null;
	const observed = peaksFromSteps(steps);
	return {
		currentDecode,
		currentPrefill,
		peakDecode: Math.max(nonNegative(options.peakDecode), observed.decode, currentDecode ?? 0),
		peakPrefill: Math.max(nonNegative(options.peakPrefill), observed.prefill, currentPrefill ?? 0),
		averageDecode: options.averageDecode ?? averageDecodeFromSteps(steps),
		averagePrefill: options.averagePrefill ?? averagePrefillFromSteps(steps),
		status: detectStatus(messages, isRunning),
		steps,
	};
}

export function createSpeedStatsBreakdown(
	sessionMessages: readonly ThreadUsageMessage[],
	subagentMessages: readonly ThreadUsageMessage[],
	isRunning: boolean,
	options: SpeedStatsBreakdownOptions = {},
): SpeedStatsData {
	const session = createSpeedStatsData(
		sessionMessages,
		options.running?.session ?? isRunning,
		options.session,
	);
	const subagents = createSpeedStatsData(
		subagentMessages,
		options.running?.subagents ?? false,
		options.subagents,
	);
	const combinedMessages = dedupeThreadMessages([...sessionMessages, ...subagentMessages]);
	const sessionLiveInput = liveDecodeInput(sessionMessages);
	const combinedLiveInput = liveDecodeInput(combinedMessages);
	const combinedOptions = { ...options.combined };
	if (
		options.session?.liveDecode !== undefined &&
		sessionLiveInput.messageId === combinedLiveInput.messageId
	) {
		combinedOptions.liveDecode = options.session.liveDecode;
	}
	const combined = createSpeedStatsData(
		combinedMessages,
		options.running?.combined ?? isRunning,
		combinedOptions,
	);
	return { ...session, breakdown: { session, subagents, combined } };
}
