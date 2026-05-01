import assert from "node:assert/strict";
import test from "node:test";

import { AmpMcpServer } from "../src/mcp.js";
import { AmpStore } from "../src/store.js";
import { createAmpStore } from "./helpers.js";

test("handles MCP initialize, tools/list, tools/call, and resources/read", async () => {
  const root = await createAmpStore();
  const server = new AmpMcpServer(await AmpStore.open(root));

  const initialize = (await server.handle({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "test-version" },
  })) as any;
  assert.equal(initialize?.["result"]?.["protocolVersion"], "test-version");

  const tools = (await server.handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {},
  })) as any;
  const toolNames = tools?.["result"]?.["tools"].map((tool: { name: string }) => tool.name);
  assert.deepEqual(toolNames, [
    "amp_store",
    "amp_recall",
    "amp_search",
    "amp_forget",
    "amp_link",
  ]);

  const call = (await server.handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "amp_recall",
      arguments: { context: "python backend", limit: 1 },
    },
  })) as any;
  assert.equal(call?.["result"]?.["isError"], false);
  assert.equal(call?.["result"]?.["structuredContent"]?.[0]?.id, "project-stack");

  const resource = (await server.handle({
    jsonrpc: "2.0",
    id: 4,
    method: "resources/read",
    params: { uri: "amp://store_test/nodes/project-stack" },
  })) as any;
  assert.match(resource?.["result"]?.["contents"]?.[0]?.["text"], /Project Stack/);
});
