# amp-mcp

`amp-mcp` exposes an Agent Memory Protocol store as MCP tools over stdio.

```bash
npm install
AMP_STORE_PATH=../../examples npm run build
AMP_STORE_PATH=../../examples node dist/src/index.js
```

Claude Desktop example:

```json
{
  "mcpServers": {
    "amp": {
      "command": "node",
      "args": ["/absolute/path/to/agentmemoryprotocol/implementations/amp-mcp/dist/src/index.js"],
      "env": {
        "AMP_STORE_PATH": "/absolute/path/to/.amp"
      }
    }
  }
}
```

Tools:

- `amp_store`
- `amp_recall`
- `amp_search`
- `amp_forget`
- `amp_link`

Resources:

- `amp://<store_id>/nodes/<node_id>`
- `amp://<store_id>/recall?context=...`
- `amp://<store_id>/search?q=...`

