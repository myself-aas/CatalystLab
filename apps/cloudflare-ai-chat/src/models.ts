export const MODELS = [
  {
    id: '@cf/zai-org/glm-4.7-flash',
    label: 'GLM 4.7 Flash',
    detail: 'Fast everyday chat',
  },
  {
    id: '@cf/meta/llama-4-scout-17b-16e-instruct',
    label: 'Llama 4 Scout',
    detail: 'Long-context responses',
  },
] as const;

export type ModelId = (typeof MODELS)[number]['id'];

export function isModelId(value: unknown): value is ModelId {
  return MODELS.some((model) => model.id === value);
}
