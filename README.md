# SpecGate

需求规约与 AI 协作平台：人和智能体在需求空间里讨论，讨论结果以**提案**形式写入**协同编辑**的规约文档（需求规格、技术方案、验收标准、待确认），三方签核通过门禁后再交给智能体实现。

技术方案见设计文档（SpecGate 项目实施技术方案）。本仓库当前实现的是**可运行的纵向切片**。

## 快速开始

```bash
pnpm install
cp .env.example .env        # 默认 LLM_FAUX=1，用内置模拟模型，无需真实模型
pnpm db:seed                # 写入示例项目 ai-interview 与 3 个账号
pnpm dev                    # 同时启动 web(5173) / server(8787) / collab(8788)
```

打开 http://localhost:5173 ，用以下任一账号登录（密码 `specgate123`）：

| 账号 | 角色 | 签核职责 |
| --- | --- | --- |
| huangqing@example.com | 产品 · 管理员 | 需求规格 |
| yejie@example.com | 开发 | 技术方案 |
| wuhao@example.com | 测试 | 验收标准 |

体验路径：需求池 → 「简历初筛评分」开启讨论 → Steve 按描述提交规则提案 → 采纳后写入右侧文档 → Kent 自动为新规则补验收标准提案 → 用测试账号在另一个浏览器采纳 → 两个窗口同时编辑同一条规则，实时同步 → 在讨论里提问，Steve 整理成待确认项 → 签核后再改内容，签核自动失效。

## 接入真实模型

模型统一走 OpenAI 兼容的 Chat Completions 接口（pi-ai 的 `openai-completions`）：

```env
LLM_FAUX=0
LLM_BASE_URL=https://your-gateway/v1
LLM_API_KEY=sk-xxx
LLM_DEFAULT_MODEL=qwen3-235b
# 可选：多模型与兼容性配置
LLM_MODELS_JSON=[{"id":"qwen3-235b","name":"Qwen3","reasoning":false,"contextWindow":131072,"maxTokens":8192,"compat":{"supportsDeveloperRole":false}}]
```

## 目录

```text
apps/
  web/        React 19 + Vite + Tailwind v4 + TanStack Query + Zustand
  server/     Hono API、/ws 事件网关、业务服务、Agent 调度（内嵌）
  collab/     协同编辑服务：y-protocols 同步、只读连接、增量持久化与压缩、内部 API
packages/
  config/     dotenv + zod 环境变量、HS256 JWT
  shared/     DTO、ProposalOp（zod + TypeBox）、事件与 WS 协议、错误码
  domain/     纯函数：需求状态机、权限矩阵、门禁计算
  db/         drizzle schema（SQLite / better-sqlite3）与迁移
  collab-core/ 产物 Yjs 文档模型、applyOps、摘要、Markdown 导出、文本绑定
  agent/      pi-ai + pi-agent-core：角色、工具、运行器、调度器、模拟模型
  ui/         主题变量（深浅色）与基础组件
```

## 测试

```bash
pnpm test        # 全部单元与集成测试（collab 与 server 用真实进程内服务）
pnpm typecheck
```

关键用例：Yjs 并发编辑收敛、服务端统一编号、只读连接写入被丢弃、apply 幂等与冲突 409、重启后内容恢复；server 端到端覆盖「开启讨论 → Steve 提案 → 权限校验 → 采纳写入文档 → Kent 补 AC → 门禁重算 → 签核失效」。

## 已实现 / 未实现

已实现：登录、项目创建与切换、需求池（特性分组、筛选、搜索）、新建特性 / 需求、开启讨论、需求空间实时讨论（@提及、#R1 引用跳转、引用到讨论、智能体流式输出）、提案卡片采纳 / 驳回（签核人权限、冲突检测、幂等）、协同编辑产物（规则 / 方案章节 / AC / 体验抽查 / 待确认）、门禁栏与状态推进、签核与自动失效、复制 Markdown、待我处理、general 频道、深浅色主题。

未实现（按设计文档后续里程碑）：成员邀请与管理页、智能体配置页、项目设置页、知识库与全文检索、附件上传、AI 拆分特性、交付实现与验收证据、版本历史与回滚。
