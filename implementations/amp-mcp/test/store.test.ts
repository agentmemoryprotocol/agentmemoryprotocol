import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { AmpStore } from "../src/store.js";
import { createAmpStore } from "./helpers.js";

test("stores, recalls, searches, forgets, and links AMP nodes", async () => {
  const root = await createAmpStore();
  const store = await AmpStore.open(root);

  const created = await store.store({
    content: "Always prefer dark mode for user interfaces.",
    tags: ["ui", "preference"],
  });
  assert.equal(created.meta.type, "preference");
  assert.equal(created.meta.author, "agent:assistant");

  const recalled = await store.recall({ context: "python backend", limit: 2 });
  assert.equal(recalled[0]?.id, "project-stack");

  const searched = await store.search({
    query: "deploy FastAPI",
    filters: { type: "procedure" },
  });
  assert.equal(searched[0]?.id, "deploy-to-production");

  const linked = await store.link({
    source: created.meta.id,
    target: "project-stack",
    relation: "relates_to",
  });
  assert.equal(linked.meta.links?.[0]?.target, "project-stack");
  assert.match(await readFile(linked.path, "utf8"), /\[\[project-stack\]\]/);

  const forgotten = await store.forget({ id: created.meta.id, reason: "no longer relevant" });
  assert.equal(forgotten.meta.status, "archived");
  assert.match(await readFile(forgotten.path, "utf8"), /Archive Note/);
});

test("reads AMP node and recall resources", async () => {
  const root = await createAmpStore();
  const store = await AmpStore.open(root);

  const node = await store.readResource("amp://store_test/nodes/project-stack");
  assert.equal(node.mimeType, "text/markdown");
  assert.match(node.text, /Project Stack/);

  const recall = await store.readResource("amp://store_test/recall?context=python");
  assert.match(recall.text, /project-stack/);
});
