import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import YAML from "yaml";

import {
  AMP_NODE_STATUSES,
  AMP_NODE_TYPES,
  type AmpManifest,
  type AmpNode,
  type AmpNodeMeta,
  type AmpNodeType,
  type ForgetInput,
  type LinkInput,
  type RankedNode,
  type RecallInput,
  type SearchInput,
  type StoreMemoryInput,
} from "./types.js";

const TYPE_DIRECTORIES: Record<AmpNodeType, string> = {
  fact: "facts",
  preference: "preferences",
  episode: "episodes",
  procedure: "procedures",
  reflection: "reflections",
  relation: "relations",
};

const DEFAULT_LIMIT = 10;

export class AmpStore {
  private constructor(
    readonly root: string,
    readonly manifest: AmpManifest,
  ) {}

  static async open(root: string): Promise<AmpStore> {
    const resolved = path.resolve(root);
    const manifestPath = path.join(resolved, "amp.yaml");
    const manifest = YAML.parse(await readFile(manifestPath, "utf8")) as AmpManifest;
    validateManifest(manifest, manifestPath);
    await ensureStoreLayout(resolved);
    return new AmpStore(resolved, manifest);
  }

  async store(input: StoreMemoryInput): Promise<AmpNode> {
    if (!input.content?.trim()) {
      throw new Error("amp_store.content is required");
    }

    const now = new Date().toISOString();
    const type = input.type ?? classify(input.content);
    const id = await this.uniqueId(slugify(titleFromContent(input.content)));
    const meta: AmpNodeMeta = {
      id,
      type,
      created: now,
      modified: now,
      author: input.author ?? defaultAuthor(this.manifest),
      source: input.source,
      confidence: input.confidence,
      status: "active",
      tags: input.tags ?? [],
      scope: input.scope ?? this.manifest.settings?.default_scope,
      links: input.links?.map((target) => ({ target, relation: "relates_to" })),
    };
    const node = {
      meta: compactMeta(meta),
      body: bodyFromContent(input.content),
      path: this.pathFor(type, id),
      markdown: "",
    };
    node.markdown = serializeNode(node.meta, node.body);
    await mkdir(path.dirname(node.path), { recursive: true });
    await writeFile(node.path, node.markdown);
    return node;
  }

  async recall(input: RecallInput): Promise<RankedNode[]> {
    if (!input.context?.trim()) {
      throw new Error("amp_recall.context is required");
    }
    const nodes = await this.listNodes();
    const types = new Set(input.types ?? []);
    return rankNodes(nodes, input.context)
      .filter((node) => node.status === "active")
      .filter((node) => types.size === 0 || types.has(node.type))
      .slice(0, input.limit ?? DEFAULT_LIMIT);
  }

  async search(input: SearchInput): Promise<RankedNode[]> {
    if (!input.query?.trim()) {
      throw new Error("amp_search.query is required");
    }
    const nodes = await this.listNodes();
    return rankNodes(nodes, input.query)
      .filter((node) => matchesFilters(node, input.filters))
      .slice(0, DEFAULT_LIMIT);
  }

  async forget(input: ForgetInput): Promise<AmpNode> {
    const node = await this.getNode(input.id);
    node.meta.status = input.superseded_by ? "superseded" : "archived";
    node.meta.superseded_by = input.superseded_by;
    node.meta.modified = new Date().toISOString();
    if (input.reason) {
      node.body = `${node.body.trimEnd()}\n\n## Archive Note\n\n${input.reason}\n`;
    }
    await this.writeNode(node);
    return node;
  }

  async link(input: LinkInput): Promise<AmpNode> {
    if (input.source === input.target) {
      throw new Error("amp_link.source and amp_link.target must differ");
    }
    const source = await this.getNode(input.source);
    await this.getNode(input.target);

    const relation = input.relation ?? "relates_to";
    const links = source.meta.links ?? [];
    if (!links.some((link) => link.target === input.target && link.relation === relation)) {
      links.push({ target: input.target, relation });
    }
    source.meta.links = links;
    source.meta.modified = new Date().toISOString();
    if (!source.body.includes(`[[${input.target}]]`)) {
      source.body = `${source.body.trimEnd()}\n\nRelated: [[${input.target}]]\n`;
    }
    await this.writeNode(source);
    return source;
  }

  async readResource(uri: string): Promise<{ mimeType: string; text: string }> {
    const parsed = new URL(uri);
    if (parsed.protocol !== "amp:") {
      throw new Error(`unsupported resource protocol: ${parsed.protocol}`);
    }
    if (parsed.hostname !== this.manifest.store.id) {
      throw new Error(`resource store_id does not match ${this.manifest.store.id}`);
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments[0] === "nodes" && segments[1]) {
      const node = await this.getNode(segments[1].replace(/\.md$/, ""));
      return { mimeType: "text/markdown", text: node.markdown };
    }

    if (segments[0] === "recall") {
      const context = parsed.searchParams.get("context");
      if (!context) throw new Error("recall resource requires context query parameter");
      const recalled = await this.recall({ context });
      return { mimeType: "text/markdown", text: formatRankedNodes(recalled) };
    }

    if (segments[0] === "search") {
      const query = parsed.searchParams.get("q");
      if (!query) throw new Error("search resource requires q query parameter");
      const results = await this.search({ query });
      return { mimeType: "text/markdown", text: formatRankedNodes(results) };
    }

    throw new Error(`unsupported AMP resource path: ${parsed.pathname}`);
  }

  async listResources(): Promise<{ uri: string; name: string; mimeType: string }[]> {
    const nodes = await this.listNodes();
    return nodes.map((node) => ({
      uri: `amp://${this.manifest.store.id}/nodes/${node.meta.id}`,
      name: node.meta.id,
      mimeType: "text/markdown",
    }));
  }

  async getNode(id: string): Promise<AmpNode> {
    const nodes = await this.listNodes();
    const node = nodes.find((candidate) => candidate.meta.id === id);
    if (!node) throw new Error(`memory node not found: ${id}`);
    return node;
  }

  async listNodes(): Promise<AmpNode[]> {
    const root = path.join(this.root, "nodes");
    const files = await markdownFiles(root);
    const nodes = await Promise.all(files.map((file) => parseNodeFile(file)));
    return nodes.sort((a, b) => a.meta.id.localeCompare(b.meta.id));
  }

  private async writeNode(node: AmpNode): Promise<void> {
    node.meta = compactMeta(node.meta);
    node.markdown = serializeNode(node.meta, node.body);
    await writeFile(node.path, node.markdown);
  }

  private pathFor(type: AmpNodeType, id: string): string {
    return path.join(this.root, "nodes", TYPE_DIRECTORIES[type], `${id}.md`);
  }

  private async uniqueId(base: string): Promise<string> {
    const nodes = await this.listNodes();
    const used = new Set(nodes.map((node) => node.meta.id));
    let id = base || "memory";
    let suffix = 2;
    while (used.has(id)) {
      id = `${base}-${suffix++}`;
    }
    return id;
  }
}

async function ensureStoreLayout(root: string): Promise<void> {
  await Promise.all([
    mkdir(path.join(root, "nodes"), { recursive: true }),
    mkdir(path.join(root, "daily"), { recursive: true }),
    mkdir(path.join(root, "index"), { recursive: true }),
    ...AMP_NODE_TYPES.map((type) =>
      mkdir(path.join(root, "nodes", TYPE_DIRECTORIES[type]), { recursive: true }),
    ),
  ]);
}

async function markdownFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return markdownFiles(full);
      if (entry.isFile() && entry.name.endsWith(".md")) return [full];
      return [];
    }),
  );
  return files.flat();
}

async function parseNodeFile(file: string): Promise<AmpNode> {
  const markdown = await readFile(file, "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(markdown);
  if (!match) {
    throw new Error(`missing frontmatter: ${file}`);
  }
  const meta = YAML.parse(match[1] ?? "") as AmpNodeMeta;
  validateNodeMeta(meta, file);
  const stem = path.basename(file, ".md");
  if (meta.id !== stem) {
    throw new Error(`node id must match filename: ${file}`);
  }
  return { meta: compactMeta(meta), body: match[2] ?? "", path: file, markdown };
}

function validateManifest(manifest: AmpManifest, file: string): void {
  if (manifest.amp !== "0.1") throw new Error(`unsupported AMP version in ${file}`);
  if (!manifest.store?.id) throw new Error(`missing store.id in ${file}`);
  if (!manifest.store?.name) throw new Error(`missing store.name in ${file}`);
  if (!manifest.store?.created) throw new Error(`missing store.created in ${file}`);
}

function validateNodeMeta(meta: AmpNodeMeta, file: string): void {
  if (!meta.id) throw new Error(`missing id in ${file}`);
  if (!AMP_NODE_TYPES.includes(meta.type)) throw new Error(`invalid type in ${file}`);
  if (!AMP_NODE_STATUSES.includes(meta.status)) throw new Error(`invalid status in ${file}`);
  for (const field of ["created", "modified", "author"] as const) {
    if (!meta[field]) throw new Error(`missing ${field} in ${file}`);
  }
}

function serializeNode(meta: AmpNodeMeta, body: string): string {
  return `---\n${YAML.stringify(compactMeta(meta)).trimEnd()}\n---\n\n${body.trimStart()}`;
}

function compactMeta(meta: AmpNodeMeta): AmpNodeMeta {
  return Object.fromEntries(
    Object.entries(meta).filter(([, value]) => {
      if (value === undefined || value === null) return false;
      if (Array.isArray(value) && value.length === 0) return false;
      return true;
    }),
  ) as AmpNodeMeta;
}

function defaultAuthor(manifest: AmpManifest): string {
  return manifest.agent?.id ? `agent:${manifest.agent.id}` : "system";
}

function titleFromContent(content: string): string {
  const heading = content.match(/^#\s+(.+)$/m)?.[1];
  return heading ?? content.split(/\r?\n/).find((line) => line.trim()) ?? "memory";
}

function bodyFromContent(content: string): string {
  if (/^#\s+/m.test(content)) return content.trimEnd() + "\n";
  const title = titleFromContent(content);
  return `# ${title}\n\n${content.trim()}\n`;
}

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return slug || `memory-${Date.now()}`;
}

function classify(content: string): AmpNodeType {
  const lower = content.toLowerCase();
  if (/\b(today|yesterday|tomorrow|20\d{2}-\d{2}-\d{2})\b/.test(lower)) return "episode";
  if (/\b(always|prefer|preference|never)\b/.test(lower)) return "preference";
  if (/\b(run|step|deploy|install|configure|procedure)\b/.test(lower)) return "procedure";
  if (/\b(lesson|noticed|reflection|takeaway|learned)\b/.test(lower)) return "reflection";
  return "fact";
}

function rankNodes(nodes: AmpNode[], query: string): RankedNode[] {
  const queryTokens = tokens(query);
  return nodes
    .map((node) => {
      const title = extractTitle(node);
      const haystack = tokens([title, node.body, node.meta.tags?.join(" ")].join(" "));
      const score = queryTokens.reduce((sum, token) => {
        const count = haystack.filter((candidate) => candidate === token).length;
        return sum + count;
      }, 0);
      return toRankedNode(node, score, title);
    })
    .filter((node) => node.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

function matchesFilters(node: RankedNode, filters: SearchInput["filters"]): boolean {
  if (!filters) return true;
  if (filters.type && node.type !== filters.type) return false;
  if (filters.status && node.status !== filters.status) return false;
  if (filters.tags?.length && !filters.tags.every((tag) => node.tags.includes(tag))) return false;
  if (filters.scope && node.scope !== filters.scope) return false;
  return true;
}

function toRankedNode(node: AmpNode, score: number, title: string): RankedNode {
  return {
    id: node.meta.id,
    type: node.meta.type,
    status: node.meta.status,
    score,
    title,
    tags: node.meta.tags ?? [],
    scope: node.meta.scope,
    path: node.path,
    excerpt: excerpt(node.body),
  };
}

function extractTitle(node: AmpNode): string {
  return node.body.match(/^#\s+(.+)$/m)?.[1] ?? node.meta.id;
}

function excerpt(body: string): string {
  return body
    .replace(/^---[\s\S]*?---/, "")
    .replace(/^#\s+.+$/m, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function tokens(input: string): string[] {
  return input.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function formatRankedNodes(nodes: RankedNode[]): string {
  if (nodes.length === 0) return "No matching AMP memories found.\n";
  return nodes
    .map((node) => `## ${node.title}\n\n- id: ${node.id}\n- type: ${node.type}\n- score: ${node.score}\n\n${node.excerpt}\n`)
    .join("\n");
}
