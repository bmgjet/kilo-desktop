import type { ThreadUsageMessage } from "./session-model-usage";

export interface ContextTimelinePoint {
	index: number;
	stepId?: string;
	timestamp?: number;
	contextUsed: number;
	inputTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	cacheRead: number;
	cacheWrite: number;
	isCompaction: boolean;
	compactionAuto?: boolean;
	compactionOverflow?: boolean;
}

export interface ContextTimeline {
	points: ContextTimelinePoint[];
	compactions: number;
	peakUsed: number;
}

type TokenUsage = {
	input: number;
	output: number;
	reasoning: number;
	cacheRead: number;
	cacheWrite: number;
};

const EMPTY_TOKENS: TokenUsage = {
	input: 0,
	output: 0,
	reasoning: 0,
	cacheRead: 0,
	cacheWrite: 0,
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: undefined;
}

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function nonNegative(value: unknown): number {
	const number = finiteNumber(value);
	return number !== undefined && number > 0 ? number : 0;
}

function isStepFinishPart(value: unknown): boolean {
	const part = asRecord(value);
	return (
		part?.type === "step-finish" ||
		part?.type === "opencode-step-finish" ||
		(part?.type === "data" && part.name === "opencode-step-finish")
	);
}

function isCompactionPart(value: unknown): boolean {
	const part = asRecord(value);
	return (
		part?.type === "compaction" ||
		part?.type === "opencode-compaction" ||
		(part?.type === "data" && part.name === "opencode-compaction") ||
		part?.name === "opencode-compaction"
	);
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
	const projected = projectedParts(message);
	if (!Array.isArray(raw) || raw.length === 0) return projected;
	if (raw.some(isCompactionPart)) return raw;
	const projectedCompactions = projected.filter(isCompactionPart);
	return projectedCompactions.length > 0 ? [...raw, ...projectedCompactions] : raw;
}

function sourceForPart(part: unknown): Record<string, unknown> {
	const record = asRecord(part) ?? {};
	const data = asRecord(record.data);
	return data ? { ...record, ...data } : record;
}

function compactionSource(part: unknown): Record<string, unknown> {
	const source = sourceForPart(part);
	const nested = asRecord(source.part);
	return nested ? { ...source, ...nested } : source;
}

function readTokens(value: unknown): TokenUsage | undefined {
	const record = asRecord(value);
	if (!record) return undefined;
	const nested = asRecord(record.tokens) ?? record;
	const cache = asRecord(nested.cache);
	const tokens = {
		input: nonNegative(nested.input),
		output: nonNegative(nested.output),
		reasoning: nonNegative(nested.reasoning),
		cacheRead: nonNegative(cache?.read ?? nested.cacheRead),
		cacheWrite: nonNegative(cache?.write ?? nested.cacheWrite),
	};
	const hasTokenValue = [
		nested.input,
		nested.output,
		nested.reasoning,
		cache?.read,
		nested.cacheRead,
		cache?.write,
		nested.cacheWrite,
	].some((value) => {
		const number = finiteNumber(value);
		return number !== undefined && number >= 0;
	});
	return hasTokenValue ? tokens : undefined;
}

function readId(source: Record<string, unknown>): string | undefined {
	for (const key of ["stepId", "stepID", "id"]) {
		const value = source[key];
		if (typeof value === "string" && value.length > 0) return value;
	}
	return undefined;
}

function readTimestamp(source: Record<string, unknown>, compaction = false): number | undefined {
	const time = asRecord(source.time);
	if (compaction) {
		const createdAt = finiteNumber(source.createdAt);
		if (createdAt !== undefined) return createdAt;
	}
	return (
		finiteNumber(time?.end) ??
		finiteNumber(time?.start) ??
		finiteNumber(time?.created) ??
		finiteNumber(source.createdAt) ??
		finiteNumber(source.timestamp)
	);
}

function readSummaryTokens(source: Record<string, unknown>): TokenUsage {
	return (
		readTokens(source.summaryTokens) ??
		readTokens(source.summary_usage) ??
		readTokens(source.tokens) ??
		EMPTY_TOKENS
	);
}

function contextOccupancy(tokens: TokenUsage): number {
	return tokens.input + tokens.output + tokens.reasoning + tokens.cacheRead + tokens.cacheWrite;
}

function pointBase(
	index: number,
	source: Record<string, unknown>,
	tokens: TokenUsage,
	contextUsed: number,
	isCompaction: boolean,
): ContextTimelinePoint {
	const stepId = readId(source);
	const timestamp = readTimestamp(source, isCompaction);
	return {
		index,
		...(stepId === undefined ? {} : { stepId }),
		...(timestamp === undefined ? {} : { timestamp }),
		contextUsed,
		inputTokens: tokens.input,
		outputTokens: tokens.output,
		reasoningTokens: tokens.reasoning,
		cacheRead: tokens.cacheRead,
		cacheWrite: tokens.cacheWrite,
		isCompaction,
	};
}

export function extractContextTimeline(
	messages: readonly ThreadUsageMessage[],
	contextWindow: number,
): ContextTimeline {
	const points: ContextTimelinePoint[] = [];
	const window = nonNegative(contextWindow);
	let compactions = 0;
	let peakUsed = 0;

	for (const message of messages) {
		for (const part of partsForMessage(message)) {
			if (isCompactionPart(part)) {
				const source = compactionSource(part);
				const summaryTokens = readSummaryTokens(source);
				const summaryUsed = contextOccupancy(summaryTokens);
				peakUsed = Math.max(peakUsed, summaryUsed);
				const point = pointBase(
					points.length,
					source,
					summaryTokens,
					window > 0 ? Math.min(summaryUsed, window) : summaryUsed,
					true,
				);
				points.push({
					...point,
					compactionAuto: source.auto === true,
					compactionOverflow: source.overflow === true,
				});
				compactions += 1;
				continue;
			}

			if (message.role !== "assistant" || !isStepFinishPart(part)) continue;
			const source = sourceForPart(part);
			const tokens = readTokens(source.tokens);
			if (!tokens) continue;
			const used = contextOccupancy(tokens);
			peakUsed = Math.max(peakUsed, used);
			points.push(
				pointBase(points.length, source, tokens, window > 0 ? Math.min(used, window) : used, false),
			);
		}
	}

	return { points, compactions, peakUsed };
}
