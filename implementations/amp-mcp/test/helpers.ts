import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function createAmpStore(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "amp-mcp-"));
  await mkdir(path.join(root, "nodes", "facts"), { recursive: true });
  await mkdir(path.join(root, "nodes", "preferences"), { recursive: true });
  await mkdir(path.join(root, "nodes", "procedures"), { recursive: true });
  await mkdir(path.join(root, "daily"), { recursive: true });
  await mkdir(path.join(root, "index"), { recursive: true });
  await writeFile(
    path.join(root, "amp.yaml"),
    `amp: "0.1"
store:
  id: "store_test"
  name: "Test Store"
  created: "2026-04-18T00:00:00Z"
agent:
  id: "assistant"
  name: "Assistant"
settings:
  default_scope: "user"
`,
  );
  await writeFile(
    path.join(root, "nodes", "facts", "project-stack.md"),
    `---
id: project-stack
type: fact
created: 2026-04-18T14:00:00Z
modified: 2026-04-18T14:00:00Z
author: agent:assistant
confidence: 0.88
status: active
tags: [python, backend]
scope: workspace
---

# Project Stack

The backend uses Python and FastAPI. See [[deploy-to-production]].
`,
  );
  await writeFile(
    path.join(root, "nodes", "procedures", "deploy-to-production.md"),
    `---
id: deploy-to-production
type: procedure
created: 2026-04-18T15:00:00Z
modified: 2026-04-18T15:00:00Z
author: agent:assistant
status: active
tags: [deployment]
scope: workspace
---

# Deploy to Production

Run tests before deploying the FastAPI service.
`,
  );
  return root;
}
