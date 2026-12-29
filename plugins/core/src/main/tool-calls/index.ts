import {
	KERNEL_OWNER,
	KernelError,
	mainHost,
	type DomainObjectCaller,
	type PluginSdk,
} from "@kilo-desktop/kernel";

import {
	Chats,
	CORE_PLUGIN_ID,
	KiloServer,
	SessionInfo,
	ToolCalls,
	type ChatStats,
	type ToolCallObservation,
} from "../../contracts";
import type { CreateKiloWorkStyleClient, KiloWorkStyleClient } from "../work-style";
import { readScalarPermissions, writeToolPermission } from "./permissions";
import {
	addManualTool,
	deriveToolCallsState,
	emptyToolCallsData,
	parseToolCallsData,
	recordToolObservation,
	setToolPermission,
	setToolRemap,
	type ToolCallsData,
} from "./store";

export interface ToolCallsOptions {
	readonly createClient: CreateKiloWorkStyleClient;
}

const TOOL_CALLS_CALLERS: ReadonlySet<string> = new Set([CORE_PLUGIN_ID, "kilo.shell"]);

function assertToolCallsCaller(caller: DomainObjectCaller): void {
	if (TOOL_CALLS_CALLERS.has(caller.pluginId)) return;
	if (caller.pluginId === KERNEL_OWNER && caller.process === "main") return;
	throw new KernelError(
		"PERMISSION_DENIED",
		"Only kilo.core and kilo.shell manage tool call settings.",
	);
}

function errorText(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

export function activateToolCalls(sdk: PluginSdk, options: ToolCallsOptions): void {
	const storage = mainHost(sdk).storage.kv<ToolCallsData>({
		namespace: "tool-calls",
		defaults: emptyToolCallsData(),
	});
	let data = parseToolCallsData(storage.snapshot());
	let disposed = false;
	let configQueue: Promise<unknown> = Promise.resolve();

	const enqueueConfig = <T>(run: () => Promise<T>): Promise<T> => {
		const result = configQueue.then(run);
		configQueue = result.catch(() => undefined);
		return result;
	};

	sdk.domainObjects.provide(ToolCalls, (ctx) => {
		const publish = (next: ToolCallsData): void => {
			data = next;
			storage.set(next);
			if (!disposed) ctx.setState(deriveToolCallsState(next));
		};

		const recordObservation = (observation: ToolCallObservation): void => {
			if (!disposed) publish(recordToolObservation(data, observation));
		};

		const recordChatStats = (stats: ChatStats): void => {
			recordObservation({ chatId: stats.chatId, tools: stats.toolCalls.byTool });
			for (const child of stats.children ?? []) recordChatStats(child);
		};

		const connectClient = async (): Promise<KiloWorkStyleClient> => {
			const server = ctx.domainObjects.get(KiloServer);
			if (!server) throw new KernelError("UNAVAILABLE", "The Kilo server isn't available.");
			return options.createClient(await server.methods.connect(undefined));
		};

		const explainFailure = (error: unknown): never => {
			sdk.logger.warn(`Could not save tool call settings: ${errorText(error)}`, error);
			if (error instanceof KernelError) throw error;
			throw new KernelError("BUSINESS", "Could not save tool call settings.", { cause: error });
		};

		const refresh = async (): Promise<{ observed: number; failed: number }> => {
			let observed = 0;
			let failed = 0;
			const sessionInfo = ctx.domainObjects.get(SessionInfo);
			const chats = ctx.domainObjects.get(Chats)?.getState().chats ?? {};
			if (sessionInfo) {
				const chatIds = Object.keys(chats);
				const results = await Promise.allSettled(
					chatIds.map((chatId) => sessionInfo.methods.chatStats({ chatId })),
				);
				for (const result of results) {
					if (result.status === "fulfilled") {
						recordChatStats(result.value);
						observed += 1;
					} else {
						failed += 1;
					}
				}
			}
			try {
				const client = await enqueueConfig(async () => {
					const connected = await connectClient();
					return connected.readGlobalPermission();
				});
				publish({ ...data, permissions: readScalarPermissions(client) });
			} catch {
				failed += 1;
			}
			return { observed, failed };
		};

		return {
			initialState: deriveToolCallsState(data),
			methods: {
				refresh: async (_input, caller) => {
					assertToolCallsCaller(caller);
					return refresh();
				},
				addTool: ({ name }, caller) => {
					assertToolCallsCaller(caller);
					publish(addManualTool(data, name));
				},
				setPermission: ({ name, permission }, caller) => {
					assertToolCallsCaller(caller);
					return enqueueConfig(async () => {
						const client = await connectClient();
						await writeToolPermission(client, name, permission);
						publish(setToolPermission(data, name, permission));
					}).catch(explainFailure);
				},
				setRemap: ({ name, remapTo }, caller) => {
					assertToolCallsCaller(caller);
					publish(setToolRemap(data, name, remapTo));
				},
			},
			start() {
				ctx.domainObjects.track(SessionInfo, {
					added(handle) {
						handle.on("observed", recordObservation);
					},
					removed() {},
				});
				ctx.onDispose(() => {
					disposed = true;
				});
			},
		};
	});
}
