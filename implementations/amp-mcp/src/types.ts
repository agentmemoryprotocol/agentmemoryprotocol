export const AMP_NODE_TYPES = [
  "fact",
  "preference",
  "episode",
  "procedure",
  "reflection",
  "relation",
] as const;

export type AmpNodeType = (typeof AMP_NODE_TYPES)[number];

export const AMP_NODE_STATUSES = [
  "active",
  "archived",
  "superseded",
  "disputed",
  "redacted",
] as const;

export type AmpNodeStatus = (typeof AMP_NODE_STATUSES)[number];

export interface AmpManifest {
  amp: string;
  store: {
    id: string;
    name: string;
    created: string;
  };
  agent?: {
    id?: string;
    name?: string;
    description?: string;
  };
  settings?: {
    default_scope?: string;
    auto_index?: boolean;
    daily_retention?: number;
  };
}

export interface AmpLink {
  target: string;
  relation?: string;
}

export interface AmpNodeMeta {
  id: string;
  type: AmpNodeType;
  created: string;
  modified: string;
  author: string;
  status: AmpNodeStatus;
  source?: string;
  confidence?: number;
  tags?: string[];
  scope?: string;
  superseded_by?: string;
  links?: AmpLink[];
}

export interface AmpNode {
  meta: AmpNodeMeta;
  body: string;
  path: string;
  markdown: string;
}

export interface StoreMemoryInput {
  content: string;
  type?: AmpNodeType;
  tags?: string[];
  links?: string[];
  author?: string;
  source?: string;
  confidence?: number;
  scope?: string;
}

export interface RecallInput {
  context: string;
  limit?: number;
  types?: AmpNodeType[];
}

export interface SearchInput {
  query: string;
  filters?: {
    type?: AmpNodeType;
    status?: AmpNodeStatus;
    tags?: string[];
    scope?: string;
  };
}

export interface ForgetInput {
  id: string;
  reason?: string;
  superseded_by?: string;
}

export interface LinkInput {
  source: string;
  target: string;
  relation?: string;
}

export interface RankedNode {
  id: string;
  type: AmpNodeType;
  status: AmpNodeStatus;
  score: number;
  title: string;
  tags: string[];
  scope?: string;
  path: string;
  excerpt: string;
}
