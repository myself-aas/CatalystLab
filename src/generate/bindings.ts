/**
 * Turns the Workers AI binding into the model stages and the embedder. Read per env object (a WeakMap, not module
 * scope), so a request never sees another environment's binding and a missing binding is re-checked each time.
 * No AI binding means null for both: the endpoints answer 503 naming the binding.
 */
import type { ModelStages } from './pipeline';
import type { Embedder } from '../library/embed';
import { type AiBinding, workersAiEmbedder, workersAiModels } from './workersAi';

export interface AiEnv { AI?: AiBinding }
export interface AiBindings { models: ModelStages | null; embedder: Embedder | null }

const cache = new WeakMap<object, AiBindings>();

export function aiBindings(env: AiEnv): AiBindings {
  const cached = cache.get(env);
  if (cached) return cached;
  const bindings: AiBindings = env.AI
    ? { models: workersAiModels(env.AI), embedder: workersAiEmbedder(env.AI) }
    : { models: null, embedder: null };
  cache.set(env, bindings);
  return bindings;
}
