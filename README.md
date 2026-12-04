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

## 交付实现

门禁全部通过后，规格签核人在门禁栏点「交付 AI 实现」：生成版本快照、冻结产物，把规约包（规格 / 方案 / 验收标准 Markdown + AC 列表）交给编码智能体。

- 未配置 `IMPL_WEBHOOK_URL`：使用内置模拟实现，James 逐条登记 AC 证据后进入验收。
- 配置后：规约包 `POST` 到该地址，外部智能体用 `Authorization: Bearer $IMPL_CALLBACK_TOKEN` 回调：
  - `POST /hooks/impl/:reqId/evidence` `{ acId, title, status: passed|failed|info, summary, artifactUrl? }`
  - `POST /hooks/impl/:reqId/done` `{ note }`

验收打回时填写归因与描述，偏差自动写入知识库「偏差记录」，智能体后续讨论会检索到。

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

关键用例：Yjs 并发编辑收敛、按 id 回滚到历史版本、服务端统一编号、只读连接写入被丢弃、apply 幂等与冲突 409、重启后内容恢复；server 端到端覆盖「开启讨论 → Steve 提案 → 权限校验 → 采纳写入文档 → Kent 补 AC → 门禁重算 → 签核失效」，以及邀请与接受、知识库全文检索（含 2 字短词）、附件上传与下载、特性 AI 拆分并创建需求、版本回滚、交付 → 模拟实现登记证据 → 打回写入偏差记录 → 再次验收通过。

## 功能

- 账号与项目：登录、邀请链接注册加入、项目创建 / 切换 / 设置 / 归档 / 删除
- 团队：成员角色、权限与签核职责管理，邀请复制 / 重发 / 撤销；智能体增删改、启停、模型与提示词配置、运行记录
- 需求池：特性分组、筛选、搜索；特性详情编辑与 AI 拆分需求
- 需求空间：实时讨论（@提及、#R1 引用、引用到讨论、附件上传与拖拽 / 粘贴、智能体流式输出）、提案采纳 / 驳回、协同编辑产物、门禁与签核、复制 Markdown、版本历史与回滚
- 交付与验收：交付实现、按 AC 展示证据、体验抽查、验收通过 / 打回（偏差回流知识库）
- 门禁规则：按 L1 / L2 / L3 配置必须 / 建议 / 不检查，自定义模糊词
- 知识库：上传 md / txt / csv / json / docx / pdf 并提取文本，FTS5 trigram 全文检索，智能体工具 `search_kb` / `read_kb_doc`
- 待我处理、general 频道、深浅色主题
