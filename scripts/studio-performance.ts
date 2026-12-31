#!/usr/bin/env node
/**
 * Studio canvas performance fixtures + workload timings (Plan 02 Task 9).
 *
 * Generates deterministic manifests at 25/100/500 nodes in chain and
 * branching shapes, validates them with the canonical parser/checker, and
 * times the pure work every canvas frame depends on: the tree/dependency/
 * mind-map projections, canvas layout, and run-state mapping.
 *
 * Browser frame-rate (the ≥50 fps @ 100 nodes exit criterion) is measured
 * separately on the recorded reference laptop and is NOT claimed by this
 * script; see docs/quality/studio-performance.md.
 *
 * Usage: npm run audit:studio-perf
 * Writes coverage/studio-performance/report.json and prints a markdown table.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseManifest, type AgentManifest, type AgentNode } from '../src/agents/manifest';
import { checkManifest } from '../src/agents/checkManifest';
import { dependencyMap, mindMapBranches, treeRows } from '../src/pages/studio/studioProjections';
import { canvasContentBounds, layoutCanvasNodes, runNodeStates } from '../src/pages/studio/studioCanvasModel';

export type StudioPerformanceShape = 'chain' | 'branching';

function positionFor(index: number): { x: number; y: number } {
  return { x: (index % 10) * 220, y: Math.floor(index / 10) * 180 };
}

function baseManifest(name: string, nodes: AgentNode[], edges: AgentManifest['workflow']['edges']): AgentManifest {
  return {
    schemaVersion: 1,
    name,
    description: '',
    instructions: '',
    model: { provider: 'stub', modelId: 'stub-model', maxOutputTokens: 1024 },
    tools: [],
    workflow: { nodes, edges },
    memory: { mode: 'none' },
    knowledge: { sourceIds: [] },
    channels: ['studio'],
    evaluation: { minPassRate: null },
    deploymentTargets: [],
    permissions: { approverRoles: ['owner'] },
    limits: { maxSteps: 100, maxTokens: 100000 },
  };
}

/** Deterministic manifest with exactly `size` nodes (all positions set). */
export function generateStudioManifest(size: number, shape: StudioPerformanceShape): AgentManifest {
  if (size < 3) throw new Error(`size must be at least 3, got ${size}`);
  const nodes: AgentNode[] = [
    { id: 'start', kind: 'trigger', label: 'Start', config: { inputKeys: ['input'] } },
  ];
  const edges: AgentManifest['workflow']['edges'] = [];
  let previousId = 'start';

  const pushStep = () => {
    const index = nodes.length;
    const id = `step-${index}`;
    nodes.push({ id, kind: 'llm', label: `Step ${index}`, config: { prompt: '', outputKey: `out${index}` } });
    edges.push({ id: `e-${previousId}-${id}`, from: previousId, fromPort: 'next', to: id });
    previousId = id;
  };

  if (shape === 'chain') {
    while (nodes.length < size - 1) pushStep();
  } else {
    while (nodes.length < size - 1) {
      const remaining = size - 1 - nodes.length;
      if (remaining < 3) {
        pushStep();
        continue;
      }
      const at = nodes.length;
      const conditionId = `cond-${at}`;
      const stepId = `step-${at + 1}`;
      const sideId = `side-${at + 2}`;
      nodes.push(
        { id: conditionId, kind: 'condition', label: `Condition ${at}`, config: { left: 'input', op: 'exists', right: '' } },
        { id: stepId, kind: 'llm', label: `Step ${at + 1}`, config: { prompt: '', outputKey: `out${at + 1}` } },
        { id: sideId, kind: 'output', label: `Aside ${at + 2}`, config: { text: '' } },
      );
      edges.push(
        { id: `e-${previousId}-${conditionId}`, from: previousId, fromPort: 'next', to: conditionId },
        { id: `e-${conditionId}-true`, from: conditionId, fromPort: 'true', to: stepId },
        { id: `e-${conditionId}-false`, from: conditionId, fromPort: 'false', to: sideId },
      );
      previousId = stepId;
    }
  }

  nodes.push({ id: 'done', kind: 'output', label: 'Done', config: { text: '' } });
  edges.push({ id: `e-${previousId}-done`, from: previousId, fromPort: 'next', to: 'done' });
  nodes.forEach((node, index) => {
    node.position = positionFor(index);
  });
  return baseManifest(`Studio performance ${size} (${shape})`, nodes, edges);
}

export interface StudioWorkloadTimings {
  treeRowsMs: number;
  dependencyMapMs: number;
  mindMapBranchesMs: number;
  layoutMs: number;
  runStatesMs: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function measure<F>(fn: () => F, iterations = 25): { medianMs: number } {
  const samples: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const started = performance.now();
    fn();
    samples.push(performance.now() - started);
  }
  return { medianMs: median(samples) };
}

/** Median timings of the pure per-frame workloads for one manifest. */
export function measureStudioWorkload(manifest: AgentManifest): StudioWorkloadTimings {
  return {
    treeRowsMs: measure(() => treeRows(manifest)).medianMs,
    dependencyMapMs: measure(() => dependencyMap(manifest)).medianMs,
    mindMapBranchesMs: measure(() => mindMapBranches(manifest)).medianMs,
    layoutMs: measure(() => layoutCanvasNodes(manifest)).medianMs,
    runStatesMs: measure(() => runNodeStates(manifest, null)).medianMs,
  };
}

export interface StudioPerformanceResult {
  size: number;
  shape: StudioPerformanceShape;
  nodes: number;
  edges: number;
  issues: number;
  contentWidth: number;
  contentHeight: number;
  timings: StudioWorkloadTimings;
}

export function runStudioPerformance(): StudioPerformanceResult[] {
  const results: StudioPerformanceResult[] = [];
  for (const shape of ['chain', 'branching'] as const) {
    for (const size of [25, 100, 500]) {
      const manifest = generateStudioManifest(size, shape);
      const parsed = parseManifest(manifest);
      if (!parsed.ok) {
        throw new Error(`generated ${shape}/${size} manifest does not parse: ${parsed.issues.map((issue) => issue.message).join('; ')}`);
      }
      const bounds = canvasContentBounds(layoutCanvasNodes(parsed.manifest));
      results.push({
        size,
        shape,
        nodes: parsed.manifest.workflow.nodes.length,
        edges: parsed.manifest.workflow.edges.length,
        issues: checkManifest(parsed.manifest).length,
        contentWidth: bounds.width,
        contentHeight: bounds.height,
        timings: measureStudioWorkload(parsed.manifest),
      });
    }
  }
  return results;
}

export function formatStudioPerformanceTable(results: StudioPerformanceResult[]): string {
  const lines = [
    '| Nodes | Shape | Edges | Issues | Tree (ms) | Dependencies (ms) | Mind map (ms) | Layout (ms) | Run states (ms) |',
    '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...results.map((result) => [
      result.size,
      result.shape,
      result.edges,
      result.issues,
      result.timings.treeRowsMs.toFixed(3),
      result.timings.dependencyMapMs.toFixed(3),
      result.timings.mindMapBranchesMs.toFixed(3),
      result.timings.layoutMs.toFixed(3),
      result.timings.runStatesMs.toFixed(3),
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |')),
  ];
  return lines.join('\n');
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const results = runStudioPerformance();
  const report = {
    generatedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    results,
  };
  const outputDir = path.join(root, 'coverage/studio-performance');
  await mkdir(outputDir, { recursive: true });
  await writeFile(path.join(outputDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(formatStudioPerformanceTable(results));
  console.log(`\nWrote ${path.relative(root, path.join(outputDir, 'report.json'))}`);
  console.log('Browser fps (≥50 @ 100 nodes) is measured on the reference laptop only; see docs/quality/studio-performance.md.');
}

const entryPoint = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (entryPoint && entryPoint === import.meta.url) {
  await main();
}
