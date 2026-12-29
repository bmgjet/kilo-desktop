import {
	ChevronDownIcon,
	ExternalLinkIcon,
	PlusIcon,
	RotateCcwIcon,
	Settings2Icon,
	Trash2Icon,
} from "lucide-react";
import { Fragment, useId, useState, type FormEvent, type ReactNode } from "react";

import { Badge } from "@kilo-desktop/ui/components/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@kilo-desktop/ui/components/table";
import { Spinner } from "@kilo-desktop/ui/components/spinner";
import { Button } from "@kilo-desktop/ui/components/button";
import { ExternalLink } from "@kilo-desktop/ui/components/external-link";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@kilo-desktop/ui/components/collapsible";
import {
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@kilo-desktop/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@kilo-desktop/ui/components/field";
import { Input } from "@kilo-desktop/ui/components/input";
import { Separator } from "@kilo-desktop/ui/components/separator";
import { Checkbox } from "@kilo-desktop/ui/components/checkbox";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@kilo-desktop/ui/components/select";
import { KernelOs } from "@kilo-desktop/kernel";
import { useDomainObject } from "@kilo-desktop/kernel/web";
import {
	Models,
	type CustomAiProvider,
	type CustomAiProviderApiFormat,
} from "@kilo-desktop/plugin-core/contracts";

import { ApiKeyField } from "./ApiKeyField";
import {
	API_FORMAT_ITEMS,
	MODEL_PRICE_ERROR,
	emptyForm,
	findDuplicate,
	formFromCustomAiProvider,
	generateProviderID,
	isHttpUrl,
	modelsFromFetch,
	toCustomAiProvider,
	validateHeaders,
	validateModelPrices,
	type CustomProviderFormState,
	type HeaderRow,
	type ModelRow,
} from "./custom-provider";

/** Same docs deep-link as Kilo VS Code / Cursor custom provider UI. */
const CUSTOM_PROVIDER_DOCS_URL = "https://kilo.ai/docs/ai-providers#custom-provider";
const MODEL_ROW_LAYOUT =
	"grid min-w-0 grid-cols-[minmax(8rem,1fr)_5.5rem_5.5rem_3.5rem] items-center gap-2";
const HEADER_ROW_LAYOUT =
	"grid min-w-0 grid-cols-[minmax(8rem,1fr)_minmax(10rem,1.5fr)_3.5rem] items-center gap-2";
const TOKEN_LIMIT_ERROR = "Token limits must be positive integers";

type CustomProviderFormProps = {
	/** The saved provider being edited; null adds a new one. */
	existing: CustomAiProvider | null;
	blockedIds: readonly string[];
	pending: boolean;
	error: string | null;
	/**
	 * `dialog` renders inside a `DialogContent` with its own header, scroll
	 * region, and footer; `inline` renders bare fields and actions for an
	 * expanded settings row.
	 */
	layout?: "dialog" | "inline";
	stepIndicator?: ReactNode;
	onBack?: () => void;
	onCancel(): void;
	onSubmit(provider: CustomAiProvider): Promise<void>;
};

export const EMBEDDED_CUSTOM_PROVIDER_CONTENT_CLASS_NAME =
	"max-h-[min(48rem,calc(100dvh-4rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0";

function emptyModel(): ModelRow {
	return { rowID: crypto.randomUUID(), id: "", reasoning: false, supportsImages: false };
}

function emptyHeader(): HeaderRow {
	return { rowID: crypto.randomUUID(), key: "", value: "" };
}

type TokenLimitValues = {
	contextWindow: number | undefined;
	maxOutputTokens: number | undefined;
};

function parseTokenLimit(raw: string): number | undefined | null {
	const text = raw.trim();
	if (!text) return undefined;
	const value = Number(text);
	return Number.isInteger(value) && value > 0 ? value : null;
}

function formatTokenCount(value: number): string {
	return Math.round(value).toLocaleString("en-US");
}

function withTokenLimits(model: ModelRow, limits: TokenLimitValues): ModelRow {
	const { contextWindow: _contextWindow, maxOutputTokens: _maxOutputTokens, ...rest } = model;
	return {
		...rest,
		...(limits.contextWindow !== undefined ? { contextWindow: limits.contextWindow } : {}),
		...(limits.maxOutputTokens !== undefined ? { maxOutputTokens: limits.maxOutputTokens } : {}),
	};
}

function validateModelLimits(model: ModelRow): string | null {
	const invalid =
		(model.contextWindow !== undefined &&
			(!Number.isInteger(model.contextWindow) || model.contextWindow <= 0)) ||
		(model.maxOutputTokens !== undefined &&
			(!Number.isInteger(model.maxOutputTokens) || model.maxOutputTokens <= 0));
	return invalid ? TOKEN_LIMIT_ERROR : null;
}

type ModelPriceValues = {
	inputPricePerMillion: number | undefined;
	outputPricePerMillion: number | undefined;
};

function parseModelPrice(raw: string): number | undefined | null {
	const text = raw.trim();
	if (!text) return undefined;
	const value = Number(text);
	return Number.isFinite(value) && value >= 0 ? value : null;
}

function withModelPrices(model: ModelRow, prices: ModelPriceValues): ModelRow {
	const {
		inputPricePerMillion: _inputPricePerMillion,
		outputPricePerMillion: _outputPricePerMillion,
		...rest
	} = model;
	return {
		...rest,
		...(prices.inputPricePerMillion !== undefined
			? { inputPricePerMillion: prices.inputPricePerMillion }
			: {}),
		...(prices.outputPricePerMillion !== undefined
			? { outputPricePerMillion: prices.outputPricePerMillion }
			: {}),
	};
}

function TokenLimitFields({
	idPrefix,
	contextWindow,
	maxOutputTokens,
	error,
	onChange,
	onError,
	qaIdPrefix,
}: {
	idPrefix: string;
	contextWindow: number | undefined;
	maxOutputTokens: number | undefined;
	error: string | null;
	onChange(limits: TokenLimitValues): void;
	onError(error: string | null): void;
	qaIdPrefix: string;
}) {
	const [contextWindowValue, setContextWindowValue] = useState(
		contextWindow === undefined ? "" : String(contextWindow),
	);
	const [maxOutputTokensValue, setMaxOutputTokensValue] = useState(
		maxOutputTokens === undefined ? "" : String(maxOutputTokens),
	);
	const context = parseTokenLimit(contextWindowValue);
	const output = parseTokenLimit(maxOutputTokensValue);
	const autoCompactDescription =
		context == null
			? "Auto-compact triggers when context usage reaches 80% of the context window."
			: `Auto-compact at ~${formatTokenCount(context * 0.8)} tokens (80% of ${formatTokenCount(context)} context window).`;
	const outputDescription =
		context != null && output != null
			? `Reserves ${formatTokenCount(output)} tokens for output.`
			: "Max output tokens limits each response length.";

	const update = (field: "contextWindow" | "maxOutputTokens", raw: string) => {
		const nextContextWindow = field === "contextWindow" ? raw : contextWindowValue;
		const nextMaxOutputTokens = field === "maxOutputTokens" ? raw : maxOutputTokensValue;
		if (field === "contextWindow") setContextWindowValue(raw);
		else setMaxOutputTokensValue(raw);
		const context = parseTokenLimit(nextContextWindow);
		const output = parseTokenLimit(nextMaxOutputTokens);
		onChange({
			contextWindow: context === null ? contextWindow : context,
			maxOutputTokens: output === null ? maxOutputTokens : output,
		});
		onError(context === null || output === null ? TOKEN_LIMIT_ERROR : null);
	};

	return (
		<div className="flex min-w-0 flex-col gap-2">
			<div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
				<Field data-invalid={Boolean(error) || undefined}>
					<FieldLabel htmlFor={`${idPrefix}-context-window`}>Context window (tokens)</FieldLabel>
					<Input
						id={`${idPrefix}-context-window`}
						type="number"
						inputMode="numeric"
						min={1}
						step={1}
						placeholder="Unknown"
						value={contextWindowValue}
						aria-invalid={Boolean(error) || undefined}
						onChange={(event) => update("contextWindow", event.target.value)}
						data-qa-id={`${qaIdPrefix}-context-window-input`}
					/>
				</Field>
				<Field data-invalid={Boolean(error) || undefined}>
					<FieldLabel htmlFor={`${idPrefix}-max-output-tokens`}>Max output tokens</FieldLabel>
					<Input
						id={`${idPrefix}-max-output-tokens`}
						type="number"
						inputMode="numeric"
						min={1}
						step={1}
						placeholder="Unknown"
						value={maxOutputTokensValue}
						aria-invalid={Boolean(error) || undefined}
						onChange={(event) => update("maxOutputTokens", event.target.value)}
						data-qa-id={`${qaIdPrefix}-max-output-tokens-input`}
					/>
				</Field>
			</div>
			<FieldDescription className="text-xs">
				{autoCompactDescription} Setting a context window tells Kilo when to summarize the
				conversation. {outputDescription} Leave blank for unknown.
			</FieldDescription>
			{error ? <FieldError>{error}</FieldError> : null}
		</div>
	);
}

function ModelPriceFields({
	idPrefix,
	inputPricePerMillion,
	outputPricePerMillion,
	error,
	onChange,
	onError,
	qaIdPrefix,
}: {
	idPrefix: string;
	inputPricePerMillion: number | undefined;
	outputPricePerMillion: number | undefined;
	error: string | null;
	onChange(prices: ModelPriceValues): void;
	onError(error: string | null): void;
	qaIdPrefix: string;
}) {
	const [inputValue, setInputValue] = useState(
		inputPricePerMillion === undefined ? "" : String(inputPricePerMillion),
	);
	const [outputValue, setOutputValue] = useState(
		outputPricePerMillion === undefined ? "" : String(outputPricePerMillion),
	);

	const update = (field: "input" | "output", raw: string) => {
		const nextInputRaw = field === "input" ? raw : inputValue;
		const nextOutputRaw = field === "output" ? raw : outputValue;
		if (field === "input") setInputValue(raw);
		else setOutputValue(raw);
		const input = parseModelPrice(nextInputRaw);
		const output = parseModelPrice(nextOutputRaw);
		onChange({
			inputPricePerMillion: input === null ? inputPricePerMillion : input,
			outputPricePerMillion: output === null ? outputPricePerMillion : output,
		});
		const invalid =
			input === null || output === null || (input === undefined) !== (output === undefined);
		onError(invalid ? MODEL_PRICE_ERROR : null);
	};

	return (
		<div className="flex min-w-0 flex-col gap-2">
			<div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
				<Field data-invalid={Boolean(error) || undefined}>
					<FieldLabel htmlFor={`${idPrefix}-input-price`}>Input price (USD / 1M tokens)</FieldLabel>
					<Input
						id={`${idPrefix}-input-price`}
						type="number"
						inputMode="decimal"
						min={0}
						step="any"
						placeholder="Unknown"
						value={inputValue}
						aria-invalid={Boolean(error) || undefined}
						onChange={(event) => update("input", event.target.value)}
						data-qa-id={`${qaIdPrefix}-input-price-input`}
					/>
				</Field>
				<Field data-invalid={Boolean(error) || undefined}>
					<FieldLabel htmlFor={`${idPrefix}-output-price`}>
						Output price (USD / 1M tokens)
					</FieldLabel>
					<Input
						id={`${idPrefix}-output-price`}
						type="number"
						inputMode="decimal"
						min={0}
						step="any"
						placeholder="Unknown"
						value={outputValue}
						aria-invalid={Boolean(error) || undefined}
						onChange={(event) => update("output", event.target.value)}
						data-qa-id={`${qaIdPrefix}-output-price-input`}
					/>
				</Field>
			</div>
			<FieldDescription className="text-xs">
				Optional API pricing for session cost estimates. Enter both prices or leave both blank.
			</FieldDescription>
			{error ? <FieldError>{error}</FieldError> : null}
		</div>
	);
}

export function CustomProviderForm({
	existing,
	blockedIds,
	pending,
	error,
	layout = "dialog",
	stepIndicator,
	onBack,
	onCancel,
	onSubmit,
}: CustomProviderFormProps) {
	const os = useDomainObject(KernelOs);
	const modelsDomain = useDomainObject(Models);
	// Several inline editors can be expanded at once, so field ids must be unique per form.
	const fieldId = useId();
	const ids = {
		name: `${fieldId}-name`,
		npm: `${fieldId}-npm`,
		url: `${fieldId}-url`,
		key: `${fieldId}-key`,
		modelId: `${fieldId}-model-id`,
		headerKey: `${fieldId}-header-key`,
		headerValue: `${fieldId}-header-value`,
	};
	const inline = layout === "inline";
	const editing = existing !== null;
	const [form, setForm] = useState<CustomProviderFormState>(() =>
		existing ? formFromCustomAiProvider(existing) : emptyForm(),
	);
	const [modelDraft, setModelDraft] = useState<ModelRow>(emptyModel);
	const [modelDraftError, setModelDraftError] = useState<string | null>(null);
	const [modelDraftLimitError, setModelDraftLimitError] = useState<string | null>(null);
	const [modelDraftPriceError, setModelDraftPriceError] = useState<string | null>(null);
	const [expandedModelLimits, setExpandedModelLimits] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const [modelLimitErrors, setModelLimitErrors] = useState<Readonly<Record<string, string>>>({});
	const [modelPriceErrors, setModelPriceErrors] = useState<Readonly<Record<string, string>>>({});
	const [headerDraft, setHeaderDraft] = useState<HeaderRow>(emptyHeader);
	const [headerDraftError, setHeaderDraftError] = useState<string | null>(null);
	const [localError, setLocalError] = useState<string | null>(null);
	const [fetchingModels, setFetchingModels] = useState(false);
	const [fetchModelsError, setFetchModelsError] = useState<string | null>(null);
	const [apiKeyChanged, setApiKeyChanged] = useState(false);
	const [advancedOpen, setAdvancedOpen] = useState(() =>
		existing ? Object.keys(existing.headers ?? {}).length > 0 : false,
	);
	const formError = localError ?? error;
	const canFetchModels = Boolean(modelsDomain) && isHttpUrl(form.baseURL.trim());
	const apiKeyRemovalPending = editing && apiKeyChanged && !form.apiKey.trim();

	const addModel = () => {
		const id = modelDraft.id.trim();
		if (!id) {
			setModelDraftError("Enter a model ID");
			return;
		}
		if (form.models.some((model) => model.id === id)) {
			setModelDraftError(`Model ID "${id}" is already added`);
			return;
		}
		if (modelDraftLimitError || modelDraftPriceError) return;
		const limitError = validateModelLimits(modelDraft);
		if (limitError) {
			setModelDraftLimitError(limitError);
			return;
		}
		const priceError = validateModelPrices(modelDraft);
		if (priceError) {
			setModelDraftPriceError(priceError);
			return;
		}
		setForm((current) => ({
			...current,
			models: [...current.models, { ...modelDraft, id }],
		}));
		setModelDraft(emptyModel());
		setModelDraftError(null);
		setModelDraftLimitError(null);
		setModelDraftPriceError(null);
	};

	const fetchModels = async () => {
		if (!modelsDomain || fetchingModels || !isHttpUrl(form.baseURL.trim())) return;
		setFetchingModels(true);
		setFetchModelsError(null);
		const headers = Object.fromEntries(
			form.headers
				.map((row) => [row.key.trim(), row.value.trim()] as const)
				.filter(([key, value]) => key && value),
		);
		try {
			const result = await modelsDomain.methods.fetchCustomProviderModels({
				...(existing && !apiKeyChanged ? { aiProviderId: existing.aiProviderId } : {}),
				baseUrl: form.baseURL.trim(),
				...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
				...(Object.keys(headers).length > 0 ? { headers } : {}),
			});
			setForm((current) => ({
				...current,
				models: [...current.models, ...modelsFromFetch(result.models, current.models)],
			}));
			setFetchingModels(false);
		} catch (error) {
			setFetchModelsError(
				error instanceof Error && error.message ? error.message : "Could not fetch models.",
			);
			setFetchingModels(false);
		}
	};

	const addHeader = () => {
		const header = {
			...headerDraft,
			key: headerDraft.key.trim(),
			value: headerDraft.value.trim(),
		};
		const validationError = validateHeaders([...form.headers, header]);
		if (validationError) {
			setHeaderDraftError(validationError);
			return;
		}
		setForm((current) => ({
			...current,
			headers: [...current.headers, header],
		}));
		setHeaderDraft(emptyHeader());
		setHeaderDraftError(null);
	};

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const aiProviderId = existing?.aiProviderId ?? generateProviderID(form.name, blockedIds);
		const pendingModel = modelDraft.id.trim() ? [{ ...modelDraft, id: modelDraft.id.trim() }] : [];
		const models = [...form.models, ...pendingModel];
		const model = findDuplicate(models.map((row) => row.id));
		if (model) {
			setModelDraftError(`Model ID "${model}" is already added`);
			return;
		}
		for (const model of models) {
			if (validateModelLimits(model)) {
				setLocalError(TOKEN_LIMIT_ERROR);
				return;
			}
			const priceError = validateModelPrices(model);
			if (priceError) {
				setLocalError(priceError);
				return;
			}
		}
		if (modelDraft.id.trim() && modelDraftLimitError) {
			setLocalError(modelDraftLimitError);
			return;
		}
		if (modelDraft.id.trim() && modelDraftPriceError) {
			setLocalError(modelDraftPriceError);
			return;
		}
		const activeRowIDs = new Set(models.map((model) => model.rowID));
		const savedModelLimitError = Object.entries(modelLimitErrors).find(([rowID]) =>
			activeRowIDs.has(rowID),
		)?.[1];
		if (savedModelLimitError) {
			setLocalError(savedModelLimitError);
			return;
		}
		const savedModelPriceError = Object.entries(modelPriceErrors).find(([rowID]) =>
			activeRowIDs.has(rowID),
		)?.[1];
		if (savedModelPriceError) {
			setLocalError(savedModelPriceError);
			return;
		}
		const pendingHeader =
			headerDraft.key.trim() || headerDraft.value.trim()
				? [{ ...headerDraft, key: headerDraft.key.trim(), value: headerDraft.value.trim() }]
				: [];
		const headers = [...form.headers, ...pendingHeader];
		const headerError = validateHeaders(headers);
		if (headerError) {
			setAdvancedOpen(true);
			setHeaderDraftError(headerError);
			return;
		}
		const provider = toCustomAiProvider(
			{ ...form, models, headers },
			{ aiProviderId, apiKey: apiKeyChanged ? form.apiKey.trim() : undefined },
		);
		if ("error" in provider) {
			setLocalError(provider.error);
			return;
		}
		setLocalError(null);
		setHeaderDraftError(null);
		void onSubmit(provider.value);
	};

	const updateModel = (index: number, patch: Partial<ModelRow>) => {
		setForm((current) => ({
			...current,
			models: current.models.map((row, rowIndex) =>
				rowIndex === index ? { ...row, ...patch } : row,
			),
		}));
	};

	const updateModelLimits = (index: number, limits: TokenLimitValues) => {
		setForm((current) => ({
			...current,
			models: current.models.map((row, rowIndex) =>
				rowIndex === index ? withTokenLimits(row, limits) : row,
			),
		}));
	};

	const updateModelPrices = (index: number, prices: ModelPriceValues) => {
		setForm((current) => ({
			...current,
			models: current.models.map((row, rowIndex) =>
				rowIndex === index ? withModelPrices(row, prices) : row,
			),
		}));
	};

	const setModelLimitError = (rowID: string, error: string | null) => {
		setModelLimitErrors((current) => {
			if (error === null) {
				if (!(rowID in current)) return current;
				const next = { ...current };
				delete next[rowID];
				return next;
			}
			return { ...current, [rowID]: error };
		});
	};

	const setModelPriceError = (rowID: string, error: string | null) => {
		setModelPriceErrors((current) => {
			if (error === null) {
				if (!(rowID in current)) return current;
				const next = { ...current };
				delete next[rowID];
				return next;
			}
			return { ...current, [rowID]: error };
		});
	};

	const toggleModelLimits = (rowID: string) => {
		const open = !expandedModelLimits.has(rowID);
		setExpandedModelLimits((current) => {
			const next = new Set(current);
			if (open) next.add(rowID);
			else next.delete(rowID);
			return next;
		});
		if (!open) {
			setModelLimitError(rowID, null);
			setModelPriceError(rowID, null);
		}
	};

	const updateAllModels = (patch: Partial<ModelRow>) => {
		setForm((current) => ({
			...current,
			models: current.models.map((row) => ({ ...row, ...patch })),
		}));
	};

	const allModelsSupportReasoning =
		form.models.length > 0 && form.models.every((model) => model.reasoning);
	const allModelsSupportImages =
		form.models.length > 0 && form.models.every((model) => model.supportsImages);

	const setupGuideLink = (
		<ExternalLink
			href={CUSTOM_PROVIDER_DOCS_URL}
			onOpen={(url) => void os?.methods.openExternal({ url }).catch(() => undefined)}
		>
			Setup guide
			<ExternalLinkIcon className="ml-1 inline size-3" />
		</ExternalLink>
	);

	const cancelOrBack = onBack ? (
		<Button type="button" variant="secondary" disabled={pending} onClick={onBack}>
			Back
		</Button>
	) : (
		<Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>
			Cancel
		</Button>
	);
	const submitButton = (
		<Button type="submit" disabled={pending} data-qa-id="kilo-providers-custom-save">
			{pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
			{pending ? (editing ? "Saving…" : "Adding…") : editing ? "Save changes" : "Add AI Provider"}
		</Button>
	);

	return (
		<form onSubmit={submit} className={inline ? "flex min-w-0 flex-col gap-5" : "contents"}>
			{inline ? null : (
				<DialogHeader className="px-4 pt-4 pr-12">
					<DialogTitle>{editing ? "Edit custom provider" : "Add custom AI provider"}</DialogTitle>
					<DialogDescription>
						Add an OpenAI- or Anthropic-compatible endpoint. {setupGuideLink}
					</DialogDescription>
				</DialogHeader>
			)}
			<div className={inline ? "min-w-0" : "scroll-fade-y min-h-0 overflow-y-auto px-4 py-4"}>
				<FieldGroup className="gap-5">
					<FieldGroup className="grid gap-4 sm:grid-cols-2">
						<Field>
							<FieldLabel htmlFor={ids.name}>Provider name</FieldLabel>
							<Input
								id={ids.name}
								value={form.name}
								onChange={(event) =>
									setForm((current) => ({ ...current, name: event.target.value }))
								}
								placeholder="Local vLLM"
								data-qa-id="kilo-providers-custom-name"
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor={ids.npm}>API format</FieldLabel>
							<Select
								items={API_FORMAT_ITEMS}
								value={form.apiFormat}
								onValueChange={(value) => {
									if (value == null) return;
									setForm((current) => ({
										...current,
										apiFormat: value as CustomAiProviderApiFormat,
									}));
								}}
							>
								<SelectTrigger
									id={ids.npm}
									className="w-full"
									data-qa-id="kilo-providers-custom-npm"
								>
									<SelectValue>
										{(value) =>
											API_FORMAT_ITEMS.find((item) => item.value === value)?.label ?? value
										}
									</SelectValue>
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{API_FORMAT_ITEMS.map((item) => (
											<SelectItem key={item.value} value={item.value}>
												{item.label}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
					</FieldGroup>

					<Field>
						<FieldLabel htmlFor={ids.url}>Base URL</FieldLabel>
						<Input
							id={ids.url}
							value={form.baseURL}
							onChange={(event) =>
								setForm((current) => ({ ...current, baseURL: event.target.value }))
							}
							placeholder="https://api.example.com/v1"
							data-qa-id="kilo-providers-custom-url"
						/>
					</Field>

					<Field className="gap-2.5">
						<div className="flex items-center justify-between gap-3">
							<FieldLabel htmlFor={ids.key}>API key</FieldLabel>
							<Badge variant={apiKeyRemovalPending ? "destructive" : "secondary"}>
								{apiKeyRemovalPending
									? "Removal pending"
									: editing && apiKeyChanged
										? "New key"
										: "Optional"}
							</Badge>
						</div>
						<ApiKeyField
							id={ids.key}
							value={form.apiKey}
							placeholder={editing ? "Enter a new API key" : "Enter an API key"}
							qaId="kilo-providers-custom-key"
							onChange={(value) => {
								setApiKeyChanged(value.trim().length > 0);
								setForm((current) => ({ ...current, apiKey: value }));
							}}
						/>
						<div className="flex items-center justify-between gap-3">
							<FieldDescription className="min-w-0">
								{apiKeyRemovalPending
									? "Any stored key will be removed when you save."
									: editing
										? "Leave blank to keep the current authentication settings."
										: "Only needed when the endpoint requires authentication."}
							</FieldDescription>
							{editing ? (
								<Button
									type="button"
									variant="ghost"
									size="xs"
									className={
										apiKeyRemovalPending
											? "-mr-1.5 w-auto shrink-0"
											: "text-destructive hover:text-destructive -mr-1.5 w-auto shrink-0"
									}
									onClick={() => {
										setApiKeyChanged(!apiKeyRemovalPending);
										setForm((current) => ({ ...current, apiKey: "" }));
									}}
									data-qa-id="kilo-providers-custom-key-remove"
								>
									{apiKeyRemovalPending ? (
										<RotateCcwIcon data-icon="inline-start" />
									) : (
										<Trash2Icon data-icon="inline-start" />
									)}
									{apiKeyRemovalPending ? "Keep stored key" : "Remove stored key"}
								</Button>
							) : null}
						</div>
					</Field>

					<Separator />

					<FieldSet className="gap-3">
						<div className="flex flex-wrap items-start justify-between gap-2">
							<div className="flex min-w-0 flex-col gap-1">
								<FieldLegend variant="label" className="mb-0">
									Models
								</FieldLegend>
								<FieldDescription>Add each model ID exposed by this endpoint.</FieldDescription>
								{fetchModelsError ? <FieldError>{fetchModelsError}</FieldError> : null}
							</div>
							<Button
								type="button"
								variant="outline"
								size="xs"
								disabled={!canFetchModels || fetchingModels}
								onClick={() => void fetchModels()}
								data-qa-id="kilo-providers-fetch-models"
							>
								{fetchingModels ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
								{fetchingModels ? "Fetching…" : "Fetch models"}
							</Button>
						</div>
						<div className="border-border overflow-hidden rounded-lg border">
							<div className="scroll-fade-y max-h-60 overflow-y-auto">
								<Table className="table-fixed" aria-label="Models">
									<TableHeader>
										<TableRow>
											<TableHead scope="col">Model ID</TableHead>
											<TableHead scope="col" className="w-[5.5rem] text-center">
												Reasoning
											</TableHead>
											<TableHead scope="col" className="w-[5.5rem] text-center">
												Images
											</TableHead>
											<TableHead scope="col" className="w-[6rem]">
												<span className="sr-only">Actions</span>
											</TableHead>
										</TableRow>
									</TableHeader>
									{form.models.length > 0 ? (
										<TableBody>
											<TableRow>
												<TableCell className="text-muted-foreground font-medium">
													All models
												</TableCell>
												<TableCell className="text-center">
													<Checkbox
														checked={allModelsSupportReasoning}
														onCheckedChange={(checked) => updateAllModels({ reasoning: checked })}
														aria-label="Toggle reasoning support for all models"
														data-qa-id="kilo-providers-model-reasoning-all"
													/>
												</TableCell>
												<TableCell className="text-center">
													<Checkbox
														checked={allModelsSupportImages}
														onCheckedChange={(checked) =>
															updateAllModels({ supportsImages: checked })
														}
														aria-label="Toggle image input support for all models"
														data-qa-id="kilo-providers-model-images-all"
													/>
												</TableCell>
												<TableCell />
											</TableRow>
											{form.models.map((model, index) => (
												<Fragment key={model.rowID}>
													<TableRow data-qa-id={`kilo-providers-model-row-${index}`}>
														<TableCell className="truncate font-mono">{model.id}</TableCell>
														<TableCell className="text-center">
															<Checkbox
																checked={model.reasoning}
																onCheckedChange={(checked) =>
																	updateModel(index, { reasoning: checked })
																}
																aria-label={`Reasoning support for ${model.id}`}
																data-qa-id={`kilo-providers-model-reasoning-${index}`}
															/>
														</TableCell>
														<TableCell className="text-center">
															<Checkbox
																checked={model.supportsImages}
																onCheckedChange={(checked) =>
																	updateModel(index, { supportsImages: checked })
																}
																aria-label={`Image input support for ${model.id}`}
																data-qa-id={`kilo-providers-model-images-${index}`}
															/>
														</TableCell>
														<TableCell className="text-center">
															<div className="flex justify-center gap-1">
																<Button
																	type="button"
																	variant="ghost"
																	size="icon-xs"
																	aria-label={`Edit model limits and pricing for ${model.id}`}
																	aria-expanded={expandedModelLimits.has(model.rowID)}
																	onClick={() => toggleModelLimits(model.rowID)}
																	data-qa-id={`kilo-providers-model-limits-toggle-${index}`}
																>
																	<Settings2Icon />
																</Button>
																<Button
																	type="button"
																	variant="ghost"
																	size="icon-xs"
																	aria-label={`Remove ${model.id}`}
																	onClick={() =>
																		setForm((current) => ({
																			...current,
																			models: current.models.filter(
																				(_, rowIndex) => rowIndex !== index,
																			),
																		}))
																	}
																	data-qa-id={`kilo-providers-model-remove-${index}`}
																>
																	<Trash2Icon />
																</Button>
															</div>
														</TableCell>
													</TableRow>
													{expandedModelLimits.has(model.rowID) ? (
														<TableRow data-qa-id={`kilo-providers-model-limits-row-${index}`}>
															<TableCell colSpan={4} className="bg-muted/20 p-3 whitespace-normal">
																<div className="flex min-w-0 flex-col gap-3">
																	<TokenLimitFields
																		idPrefix={`${fieldId}-model-${index}-limits`}
																		contextWindow={model.contextWindow}
																		maxOutputTokens={model.maxOutputTokens}
																		error={modelLimitErrors[model.rowID] ?? null}
																		onChange={(limits) => updateModelLimits(index, limits)}
																		onError={(error) => setModelLimitError(model.rowID, error)}
																		qaIdPrefix={`kilo-providers-model-limits-${index}`}
																	/>
																	<ModelPriceFields
																		idPrefix={`${fieldId}-model-${index}-prices`}
																		inputPricePerMillion={model.inputPricePerMillion}
																		outputPricePerMillion={model.outputPricePerMillion}
																		error={modelPriceErrors[model.rowID] ?? null}
																		onChange={(prices) => updateModelPrices(index, prices)}
																		onError={(error) => setModelPriceError(model.rowID, error)}
																		qaIdPrefix={`kilo-providers-model-limits-${index}`}
																	/>
																</div>
															</TableCell>
														</TableRow>
													) : null}
												</Fragment>
											))}
										</TableBody>
									) : null}
								</Table>
							</div>
							<Field
								data-invalid={Boolean(
									modelDraftError || modelDraftLimitError || modelDraftPriceError,
								)}
								className="border-border border-t p-2.5"
							>
								<FieldLabel htmlFor={ids.modelId} className="sr-only">
									Model ID
								</FieldLabel>
								<div className={MODEL_ROW_LAYOUT}>
									<Input
										id={ids.modelId}
										className="min-w-40 flex-1"
										placeholder="e.g. gpt-4.1"
										value={modelDraft.id}
										aria-invalid={Boolean(modelDraftError) || undefined}
										onChange={(event) => {
											setModelDraft((current) => ({ ...current, id: event.target.value }));
											setModelDraftError(null);
										}}
										onKeyDown={(event) => {
											if (event.key !== "Enter") return;
											event.preventDefault();
											addModel();
										}}
										data-qa-id="kilo-providers-model-id-input"
									/>
									<div className="flex justify-center">
										<Checkbox
											checked={modelDraft.reasoning}
											onCheckedChange={(checked) =>
												setModelDraft((current) => ({ ...current, reasoning: checked }))
											}
											aria-label="Reasoning support for new model"
											data-qa-id="kilo-providers-model-reasoning-input"
										/>
									</div>
									<div className="flex justify-center">
										<Checkbox
											checked={modelDraft.supportsImages}
											onCheckedChange={(checked) =>
												setModelDraft((current) => ({ ...current, supportsImages: checked }))
											}
											aria-label="Image input support for new model"
											data-qa-id="kilo-providers-model-images-input"
										/>
									</div>
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="w-full"
										disabled={!modelDraft.id.trim()}
										onClick={addModel}
										data-qa-id="kilo-providers-add-model"
									>
										<PlusIcon data-icon="inline-start" />
										Add
									</Button>
								</div>
								<TokenLimitFields
									key={`${modelDraft.rowID}-limits`}
									idPrefix={`${fieldId}-model-draft`}
									contextWindow={modelDraft.contextWindow}
									maxOutputTokens={modelDraft.maxOutputTokens}
									error={modelDraftLimitError}
									onChange={(limits) =>
										setModelDraft((current) => withTokenLimits(current, limits))
									}
									onError={setModelDraftLimitError}
									qaIdPrefix="kilo-providers-model"
								/>
								<ModelPriceFields
									key={`${modelDraft.rowID}-prices`}
									idPrefix={`${fieldId}-model-draft-prices`}
									inputPricePerMillion={modelDraft.inputPricePerMillion}
									outputPricePerMillion={modelDraft.outputPricePerMillion}
									error={modelDraftPriceError}
									onChange={(prices) =>
										setModelDraft((current) => withModelPrices(current, prices))
									}
									onError={setModelDraftPriceError}
									qaIdPrefix="kilo-providers-model"
								/>
								{modelDraftError ? <FieldError>{modelDraftError}</FieldError> : null}
							</Field>
						</div>
					</FieldSet>

					<Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
						<div className="border-border overflow-hidden rounded-lg border">
							<CollapsibleTrigger
								type="button"
								className="group hover:bg-muted flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors"
								data-qa-id="kilo-providers-custom-advanced"
							>
								<div className="min-w-0">
									<p className="text-sm font-medium">Advanced settings</p>
									<p className="text-muted-foreground text-xs">
										Custom request headers
										{form.headers.length ? ` · ${form.headers.length}` : ""}
									</p>
								</div>
								<ChevronDownIcon className="text-muted-foreground size-4 transition-transform group-aria-expanded:rotate-180" />
							</CollapsibleTrigger>
							<CollapsibleContent>
								<Separator />
								<FieldSet className="gap-2 p-3">
									<FieldLegend className="sr-only">Custom headers</FieldLegend>
									<FieldDescription>
										Header values are saved to your configuration. Use {"{env:MY_API_TOKEN}"} for
										secrets.
									</FieldDescription>
									<div className="border-border overflow-hidden rounded-lg border">
										<div className="scroll-fade-y max-h-48 overflow-y-auto">
											<Table className="table-fixed" aria-label="Custom request headers">
												<TableHeader>
													<TableRow>
														<TableHead scope="col" className="w-[40%]">
															Name
														</TableHead>
														<TableHead scope="col">Value</TableHead>
														<TableHead scope="col" className="w-14">
															<span className="sr-only">Actions</span>
														</TableHead>
													</TableRow>
												</TableHeader>
												{form.headers.length > 0 ? (
													<TableBody>
														{form.headers.map((header, index) => (
															<TableRow key={header.rowID}>
																<TableCell
																	className="truncate font-mono text-xs"
																	title={header.key}
																>
																	{header.key}
																</TableCell>
																<TableCell
																	className="truncate font-mono text-xs"
																	title={header.value}
																>
																	{header.value}
																</TableCell>
																<TableCell className="text-center">
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon-xs"
																		aria-label={`Remove header ${index + 1}`}
																		onClick={() =>
																			setForm((current) => ({
																				...current,
																				headers: current.headers.filter(
																					(_, rowIndex) => rowIndex !== index,
																				),
																			}))
																		}
																		data-qa-id={`kilo-providers-header-remove-${index}`}
																	>
																		<Trash2Icon />
																	</Button>
																</TableCell>
															</TableRow>
														))}
													</TableBody>
												) : null}
											</Table>
										</div>
										<Field
											data-invalid={Boolean(headerDraftError)}
											className="border-border border-t p-2.5"
										>
											<div className={HEADER_ROW_LAYOUT}>
												<Field className="gap-0">
													<FieldLabel htmlFor={ids.headerKey} className="sr-only">
														Header name
													</FieldLabel>
													<Input
														id={ids.headerKey}
														placeholder="e.g. Authorization"
														value={headerDraft.key}
														aria-invalid={Boolean(headerDraftError) || undefined}
														onChange={(event) => {
															setHeaderDraft((current) => ({
																...current,
																key: event.target.value,
															}));
															setHeaderDraftError(null);
														}}
														onKeyDown={(event) => {
															if (event.key !== "Enter") return;
															event.preventDefault();
															addHeader();
														}}
														data-qa-id="kilo-providers-header-key-input"
													/>
												</Field>
												<Field className="gap-0">
													<FieldLabel htmlFor={ids.headerValue} className="sr-only">
														Header value
													</FieldLabel>
													<Input
														id={ids.headerValue}
														placeholder="e.g. Bearer {env:API_TOKEN}"
														value={headerDraft.value}
														aria-invalid={Boolean(headerDraftError) || undefined}
														onChange={(event) => {
															setHeaderDraft((current) => ({
																...current,
																value: event.target.value,
															}));
															setHeaderDraftError(null);
														}}
														onKeyDown={(event) => {
															if (event.key !== "Enter") return;
															event.preventDefault();
															addHeader();
														}}
														data-qa-id="kilo-providers-header-value-input"
													/>
												</Field>
												<Button
													type="button"
													variant="outline"
													size="sm"
													className="w-full"
													disabled={!headerDraft.key.trim() || !headerDraft.value.trim()}
													onClick={addHeader}
													data-qa-id="kilo-providers-add-header"
												>
													<PlusIcon data-icon="inline-start" />
													Add
												</Button>
											</div>
											{headerDraftError ? <FieldError>{headerDraftError}</FieldError> : null}
										</Field>
									</div>
								</FieldSet>
							</CollapsibleContent>
						</div>
					</Collapsible>

					{formError ? (
						<Field data-invalid>
							<FieldError>{formError}</FieldError>
						</Field>
					) : null}
				</FieldGroup>
			</div>
			{inline ? (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p className="text-muted-foreground text-xs">
						OpenAI- or Anthropic-compatible endpoint. {setupGuideLink}
					</p>
					<div className="ml-auto flex gap-2">
						{cancelOrBack}
						{submitButton}
					</div>
				</div>
			) : (
				<DialogFooter className="m-0 rounded-b-xl px-4 py-3">
					{stepIndicator}
					{cancelOrBack}
					{submitButton}
				</DialogFooter>
			)}
		</form>
	);
}
