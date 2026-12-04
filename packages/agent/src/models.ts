import type { Model } from '@mariozechner/pi-ai'

export interface ModelEnv {
  LLM_BASE_URL: string
  LLM_DEFAULT_MODEL: string
  LLM_MODELS_JSON?: string | undefined
}

export interface ModelEntry {
  id: string
  name: string
  reasoning?: boolean
  contextWindow?: number
  maxTokens?: number
  compat?: Model<'openai-completions'>['compat']
}

/** 所有模型都注册为 openai-completions，指向同一个 OpenAI 兼容网关 */
export function buildModels(env: ModelEnv): Map<string, Model<'openai-completions'>> {
  const entries: ModelEntry[] = env.LLM_MODELS_JSON
    ? (JSON.parse(env.LLM_MODELS_JSON) as ModelEntry[])
    : [{ id: env.LLM_DEFAULT_MODEL, name: env.LLM_DEFAULT_MODEL }]
  return new Map(
    entries.map((e) => [
      e.id,
      {
        id: e.id,
        name: e.name ?? e.id,
        api: 'openai-completions',
        provider: 'specgate-gateway',
        baseUrl: env.LLM_BASE_URL,
        reasoning: e.reasoning ?? false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: e.contextWindow ?? 128000,
        maxTokens: e.maxTokens ?? 8192,
        // 自建网关常见差异：默认按保守值处理，可在 LLM_MODELS_JSON 中覆盖
        compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: 'max_tokens', ...e.compat },
      } satisfies Model<'openai-completions'>,
    ]),
  )
}

export function listModelIds(env: ModelEnv): string[] {
  return [...buildModels(env).keys()]
}
