import { type AmpStore } from "./store.js";
import type {
  ForgetInput,
  LinkInput,
  RecallInput,
  SearchInput,
  StoreMemoryInput,
} from "./types.js";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: Json;
  method?: string;
  params?: Record<string, unknown>;
}

export class AmpMcpServer {
  constructor(private readonly store: AmpStore) {}

  async handle(request: JsonRpcRequest): Promise<Json | undefined> {
    if (request.id === undefined) return undefined;
    if (!request.method) return error(request.id, -32600, "missing JSON-RPC method");

    try {
      switch (request.method) {
        case "initialize":
          return result(request.id, this.initialize(request));
        case "tools/list":
          return result(request.id, { tools: toolDefinitions() });
        case "tools/call":
          return result(request.id, await this.callTool(request.params ?? {}));
        case "resources/list":
          return result(request.id, { resources: await this.store.listResources() });
        case "resources/read":
          return result(request.id, await this.readResource(request.params ?? {}));
        default:
          return error(request.id, -32601, "method not found");
      }
    } catch (caught) {
      return error(request.id, -32603, caught instanceof Error ? caught.message : String(caught));
    }
  }

  private initialize(request: JsonRpcRequest): Json {
    const params = request.params ?? {};
    return {
      protocolVersion:
        typeof params.protocolVersion === "string" ? params.protocolVersion : "2024-11-05",
      capabilities: {
        tools: {},
        resources: {},
      },
      serverInfo: {
        name: "amp-mcp",
        version: "0.1.0",
      },
    };
  }

  private async callTool(params: Record<string, unknown>): Promise<Json> {
    if (typeof params.name !== "string") throw new Error("tools/call requires params.name");
    const args = asRecord(params.arguments ?? {});

    switch (params.name) {
      case "amp_store":
        return toolResult(await this.store.store(args as unknown as StoreMemoryInput));
      case "amp_recall":
        return toolResult(await this.store.recall(args as unknown as RecallInput));
      case "amp_search":
        return toolResult(await this.store.search(args as unknown as SearchInput));
      case "amp_forget":
        return toolResult(await this.store.forget(args as unknown as ForgetInput));
      case "amp_link":
        return toolResult(await this.store.link(args as unknown as LinkInput));
      default:
        throw new Error(`unknown AMP tool: ${params.name}`);
    }
  }

  private async readResource(params: Record<string, unknown>): Promise<Json> {
    if (typeof params.uri !== "string") throw new Error("resources/read requires params.uri");
    const content = await this.store.readResource(params.uri);
    return {
      contents: [
        {
          uri: params.uri,
          mimeType: content.mimeType,
          text: content.text,
        },
      ],
    };
  }
}

function toolDefinitions(): Json[] {
  return [
    {
      name: "amp_store",
      description: "Store a new AMP memory node. Type is auto-classified when omitted.",
      inputSchema: {
        type: "object",
        properties: {
          content: { type: "string" },
          type: {
            type: "string",
            enum: ["fact", "preference", "episode", "procedure", "reflection", "relation"],
          },
          tags: { type: "array", items: { type: "string" } },
          links: { type: "array", items: { type: "string" } },
        },
        required: ["content"],
      },
    },
    {
      name: "amp_recall",
      description: "Recall active memories relevant to a context string.",
      inputSchema: {
        type: "object",
        properties: {
          context: { type: "string" },
          limit: { type: "integer", default: 10 },
          types: { type: "array", items: { type: "string" } },
        },
        required: ["context"],
      },
    },
    {
      name: "amp_search",
      description: "Search memories by keyword with optional filters.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          filters: { type: "object" },
        },
        required: ["query"],
      },
    },
    {
      name: "amp_forget",
      description: "Archive or supersede a memory node.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          reason: { type: "string" },
          superseded_by: { type: "string" },
        },
        required: ["id"],
      },
    },
    {
      name: "amp_link",
      description: "Create a typed link between two memory nodes.",
      inputSchema: {
        type: "object",
        properties: {
          source: { type: "string" },
          target: { type: "string" },
          relation: { type: "string", default: "relates_to" },
        },
        required: ["source", "target"],
      },
    },
  ];
}

function toolResult(structuredContent: unknown): Json {
  const text = JSON.stringify(structuredContent, null, 2);
  return {
    content: [{ type: "text", text }],
    structuredContent: structuredContent as Json,
    isError: false,
  };
}

function result(id: Json, value: Json): Json {
  return { jsonrpc: "2.0", id, result: value };
}

function error(id: Json, code: number, message: string): Json {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}
