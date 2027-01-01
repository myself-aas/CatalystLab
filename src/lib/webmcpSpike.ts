/**
 * D19: WebMCP spike — EXPERIMENTAL ONLY.
 *
 * WebMCP (`navigator.modelContext`) is a Chrome early-preview API. Per
 * `docs/architecture/webmcp-decision.md`, no production surface may
 * depend on it. This module is the single, contained spike: it
 * feature-detects the preview API and — only when the build flag
 * `VITE_WEBMCP_SPIKE=1` is set AND a caller explicitly invokes
 * `enableWebmcpSpike()` (the consent gesture) — registers one
 * read-only tool. It is imported by nothing in production code; the
 * ratchet test in `webmcpSpike.test.ts` fails if `modelContext` (or an
 * import of this module) appears anywhere else under `src/`.
 */

export interface WebmcpToolDefinition {
  name: string;
  description: string;
  execute: (input: unknown) => Promise<unknown>;
}

export interface WebmcpControllerLike {
  registerTool?: (tool: WebmcpToolDefinition) => unknown;
}

export interface WebmcpNavigatorLike {
  modelContext?: WebmcpControllerLike;
}

export type WebmcpSpikeResult =
  | { registered: false; reason: 'flag-off' | 'unsupported' }
  | { registered: true; toolName: string };

export const WEBMCP_SPIKE_TOOL_NAME = 'catalystlab.capabilities';

export function isWebmcpSpikeFlagEnabled(envValue: string | undefined): boolean {
  return envValue === '1';
}

function spikeFlagFromBuild(): string | undefined {
  try {
    return import.meta.env.VITE_WEBMCP_SPIKE as string | undefined;
  } catch {
    return undefined;
  }
}

/** Structural detection of the early-preview surface; absence is normal. */
export function detectWebmcp(nav: WebmcpNavigatorLike | undefined): WebmcpControllerLike | null {
  const controller = nav?.modelContext;
  return controller && typeof controller.registerTool === 'function' ? controller : null;
}

/**
 * The spike tool: static, read-only capability facts. It performs no
 * network calls and mutates nothing — a browser agent calling it
 * learns the same thing `/api/agents/capabilities` advertises.
 */
export const webmcpSpikeTool: WebmcpToolDefinition = {
  name: WEBMCP_SPIKE_TOOL_NAME,
  description: 'Experimental WebMCP spike: reports CatalystLab simulation-mode capabilities. Makes no changes.',
  execute: async () => ({
    mode: 'simulation',
    compiler: 'deterministic',
    webmcp: 'experimental-spike',
  }),
};

/**
 * Consent-gated registration. Without the build flag this is inert
 * even on a browser exposing the preview API; without the API it is
 * inert even with the flag. Registration happens at most once per
 * call — callers decide when (the consent gesture is theirs).
 */
export function enableWebmcpSpike(
  nav: WebmcpNavigatorLike | undefined = (
    typeof navigator === 'undefined' ? undefined : (navigator as WebmcpNavigatorLike)
  ),
  envFlag: string | undefined = spikeFlagFromBuild(),
): WebmcpSpikeResult {
  if (!isWebmcpSpikeFlagEnabled(envFlag)) {
    return { registered: false, reason: 'flag-off' };
  }
  const controller = detectWebmcp(nav);
  if (!controller?.registerTool) {
    return { registered: false, reason: 'unsupported' };
  }
  controller.registerTool(webmcpSpikeTool);
  return { registered: true, toolName: WEBMCP_SPIKE_TOOL_NAME };
}
