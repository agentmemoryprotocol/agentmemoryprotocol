#!/usr/bin/env node
import readline from "node:readline";

import { AmpMcpServer } from "./mcp.js";
import { AmpStore } from "./store.js";

const storePath = process.env.AMP_STORE_PATH ?? process.cwd();
const store = await AmpStore.open(storePath);
const server = new AmpMcpServer(store);

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

for await (const line of rl) {
  if (!line.trim()) continue;

  let response: unknown;
  try {
    response = await server.handle(JSON.parse(line));
  } catch (caught) {
    response = {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32700,
        message: caught instanceof Error ? caught.message : String(caught),
      },
    };
  }

  if (response !== undefined) {
    process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}
