import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as loadDotenv } from 'dotenv'
import { z } from 'zod'

/** 仓库根目录：从本文件向上查找 pnpm-workspace.yaml */
export function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 8; i++) {
    if (existsSync(resolve(dir, 'pnpm-workspace.yaml'))) return dir
    dir = dirname(dir)
  }
  return process.cwd()
}

let loaded = false
function loadFiles() {
  if (loaded) return
  loaded = true
  const root = repoRoot()
  for (const f of ['.env.local', '.env']) {
    const p = resolve(root, f)
    if (existsSync(p)) loadDotenv({ path: p, override: false, quiet: true })
  }
}

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => v === true || v === '1' || v === 'true')

export const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_PATH: z.string().default('./data/specgate.db'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  REPO_DIR: z.string().default('./data/repos'),
  SERVER_PORT: z.coerce.number().default(8787),
  COLLAB_PORT: z.coerce.number().default(8788),
  COLLAB_INTERNAL_URL: z.string().default('http://127.0.0.1:8788'),
  SERVER_INTERNAL_URL: z.string().default('http://127.0.0.1:8787'),
  INTERNAL_TOKEN: z.string().min(8).default('dev-internal-token'),
  JWT_SECRET: z.string().min(16).default('dev-jwt-secret-please-change'),
  LLM_BASE_URL: z.string().default('http://127.0.0.1:11434/v1'),
  LLM_API_KEY: z.string().default('dummy'),
  LLM_DEFAULT_MODEL: z.string().default('default'),
  LLM_MODELS_JSON: z.string().optional(),
  LLM_FAUX: bool.default(false),
  AGENT_CONCURRENCY: z.coerce.number().int().min(1).default(4),
  AGENT_MAX_TURNS: z.coerce.number().int().min(1).default(12),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  IMPL_WEBHOOK_URL: z.string().optional(),
  IMPL_CALLBACK_TOKEN: z.string().default('dev-impl-callback-token'),
  PUBLIC_URL: z.string().default('http://localhost:5173'),

  /* 账号与安全 */
  APP_SECRET: z.string().min(16).default('dev-app-secret-please-change-32b'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  ALLOW_SIGNUP: bool.default(true),
  REQUIRE_EMAIL_VERIFICATION: bool.default(true),
  /** 开发环境：显示「模拟登录」提供方，并在 /dev/mail 查看发出的邮件 */
  AUTH_DEV_TOOLS: bool.default(false),
  /** 允许测试中跳过域名 DNS 校验 */
  DOMAIN_VERIFY_BYPASS: bool.default(false),

  /* 邮件 */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('SpecGate <no-reply@specgate.local>'),

  /* 第三方登录：配置了 ID 与密钥的提供方才会显示 */
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITLAB_URL: z.string().default('https://gitlab.com'),
  GITLAB_CLIENT_ID: z.string().optional(),
  GITLAB_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_TENANT: z.string().default('common'),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  OIDC_NAME: z.string().default('企业 SSO'),
  OIDC_ISSUER: z.string().optional(),
  OIDC_CLIENT_ID: z.string().optional(),
  OIDC_CLIENT_SECRET: z.string().optional(),
  FEISHU_APP_ID: z.string().optional(),
  FEISHU_APP_SECRET: z.string().optional(),
  DINGTALK_CLIENT_ID: z.string().optional(),
  DINGTALK_CLIENT_SECRET: z.string().optional(),
  WECOM_CORP_ID: z.string().optional(),
  WECOM_AGENT_ID: z.string().optional(),
  WECOM_SECRET: z.string().optional(),
})

export type Env = z.infer<typeof baseEnvSchema>

/** 读取 .env.local / .env 并用 zod 校验；校验失败直接退出 */
export function loadEnv(overrides: Record<string, string | undefined> = {}): Env {
  loadFiles()
  const parsed = baseEnvSchema.safeParse({ ...process.env, ...overrides })
  if (!parsed.success) {
    console.error('环境变量校验失败：')
    for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`)
    process.exit(1)
  }
  const env = parsed.data
  // 相对路径统一解析到仓库根目录
  const root = repoRoot()
  if (env.DATABASE_PATH !== ':memory:') env.DATABASE_PATH = resolve(root, env.DATABASE_PATH)
  env.UPLOAD_DIR = resolve(root, env.UPLOAD_DIR)
  env.REPO_DIR = resolve(root, env.REPO_DIR)
  return env
}
export * from './jwt.js'
