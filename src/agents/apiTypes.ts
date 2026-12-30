import type { AgentManifest } from './manifest';
import type { ManifestIssue } from './checkManifest';

/** JSON shapes shared by the agents API and the studio UI. Dates are ISO strings. */
export interface AgentSummary {
  id: string;
  name: string;
  revision: number;
  latestVersion: number | null;
  updatedAt: string;
}

export interface AgentDetail extends AgentSummary {
  manifest: AgentManifest;
  role: 'owner' | 'editor' | 'viewer';
  issues: ManifestIssue[];
}

export interface AgentVersionSummary {
  version: number;
  manifest: AgentManifest;
  publishedAt: string;
}
