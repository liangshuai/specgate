import { loadEnv } from '@specgate/config'
import { hashPassword, openDb, projectMembers, runMigrations, users, requirements, eq, count } from '@specgate/db'
import { Bus } from '../realtime/bus.js'
import { consoleLogger, type Deps } from '../deps.js'
import { httpCollabClient } from '../collab-client.js'
import { createProject } from '../services/project.js'
import { addOrgMember, createOrg } from '../services/orgs.js'
import { createFeature, createRequirement } from '../services/requirement.js'
import { createChannel, saveIteration, saveSkill } from '../services/workspace.js'
import { addKbText } from '../services/kb.js'
import { agents } from '@specgate/db'

const env = loadEnv()
const db = openDb(env.DATABASE_PATH)
runMigrations(db)
const deps: Deps = { env, db, bus: new Bus(), collab: httpCollabClient(env.COLLAB_INTERNAL_URL, env.INTERNAL_TOKEN), clock: Date.now, log: consoleLogger }

if ((db.select({ n: count() }).from(users).get()?.n ?? 0) > 0) {
  console.log('数据库已有数据，跳过种子。需要重置请运行 pnpm db:reset')
  process.exit(0)
}


const PASSWORD = 'specgate123'
const people = [
  { id: 'u_hq', email: 'huangqing@example.com', name: '黄晴', initials: '黄晴', role: 'product' as const, perm: 'admin' as const, signoff: 'spec' as const },
  { id: 'u_yj', email: 'yejie@example.com', name: '叶杰', initials: '叶杰', role: 'dev' as const, perm: 'member' as const, signoff: 'tech' as const },
  { id: 'u_wh', email: 'wuhao@example.com', name: '吴昊', initials: '吴昊', role: 'test' as const, perm: 'member' as const, signoff: 'ac' as const },
  { id: 'u_lx', email: 'linxia@example.com', name: '林夏', initials: '林夏', role: 'design' as const, perm: 'member' as const, signoff: 'design' as const },
]
for (const p of people) db.insert(users).values({ id: p.id, email: p.email, name: p.name, initials: p.initials, passwordHash: hashPassword(PASSWORD), emailVerifiedAt: Date.now(), createdAt: Date.now() }).run()

const org = createOrg(deps, 'u_hq', { name: '示例科技', slug: 'example' })
for (const p of people) if (p.id !== 'u_hq') addOrgMember(deps, org.id, p.id, p.id === 'u_yj' ? 'admin' : 'member', 'invite', 'u_hq')
const proj = createProject(deps, 'u_hq', { name: 'ai-interview', description: 'AI 面试', color: '#1F2329', abbr: 'AI', withDefaultAgents: true, orgId: org.id })
for (const p of people.slice(1)) db.insert(projectMembers).values({ projectId: proj.id, userId: p.id, role: p.role, perm: p.perm, signoff: p.signoff, joinedAt: Date.now() }).run()

const it1 = saveIteration(deps, proj.id, { name: 'v1.0', goal: '简历初筛与 AI 一面上线', startDate: '2026-11-16', endDate: '2026-12-11', status: 'active' })
const it2 = saveIteration(deps, proj.id, { name: 'v1.2', goal: 'AI 二面辅助', startDate: '2026-12-14', endDate: '2027-01-08' })

const f1 = createFeature(deps, proj.id, { name: '智能简历初筛', goal: '初筛人效提升 3 倍，标准一致', scope: 'JD 管理、简历解析、打分与建议', metric: '初筛耗时下降 60%；HR 复核推翻率低于 15%', iteration: it1.id })
const f2 = createFeature(deps, proj.id, { name: 'AI 一面', goal: 'AI 完成标准化一面，二面由人负责', scope: '题库、面试过程、面试报告', metric: '一面通过者的二面通过率 ≥ 50%', iteration: it1.id })
createFeature(deps, proj.id, { name: 'AI 二面辅助', goal: '辅助面试官完成二面', scope: '首版不做，v1.2 规划', metric: '面试官准备时间下降 50%', iteration: it2.id })

const reqs = [
  { title: '岗位 JD 管理', featureId: f1.id, priority: 'P0' as const, level: 'L1' as const, description: '维护岗位 JD 的必备项和加分项，供初筛打分使用。' },
  { title: '简历初筛评分', featureId: f1.id, priority: 'P0' as const, level: 'L2' as const, description: '支持上传 PDF、Word 格式简历，单个文件不超过 10 MB。AI 按岗位 JD 的必备项和加分项打分（0–100），每一项给出简历原文中的命中依据。年龄、性别、婚育状况、照片不参与评分。' },
  { title: 'AI 一面题库生成', featureId: f2.id, priority: 'P0' as const, level: 'L2' as const, description: '根据岗位 JD 的每项必备能力生成 2–3 道题，每道题附评分要点，HR 可以增删改。' },
  { title: '面试报告生成', featureId: f2.id, priority: 'P1' as const, level: 'L2' as const, description: '一面结束后 5 分钟内生成结构化面试报告，包含能力维度评分、亮点与风险、原话摘录。' },
]
for (const r of reqs) createRequirement(deps, 'u_hq', proj.id, { ...r, iteration: it1.id })

// 技能、频道、知识库
const gwt = saveSkill(deps, 'u_hq', proj.id, {
  name: '验收标准写法',
  description: '把业务规则写成可自动断言的 Given/When/Then',
  content: '1. 每条规则至少一条正向、一条反向用例。\n2. Then 必须是可断言的结果：接口返回字段、数据库状态或页面元素，禁止「正常」「成功」这类词。\n3. 数量边界写具体值和边界外一个值。\n4. method 优先 api，其次 e2e；纯视觉判断才用 manual。',
})
const sec = saveSkill(deps, 'u_hq', proj.id, {
  name: '个人信息合规检查',
  description: '涉及简历、候选人信息时检查采集、存储与展示的合规要求',
  content: '检查：最小必要采集；敏感字段（身份证、婚育、照片）不得参与评分；存储加密；展示脱敏；保留期限与删除；操作留痕。发现问题提交为待确认项。',
})
for (const a of db.select().from(agents).where(eq(agents.projectId, proj.id)).all()) {
  if (a.roleKey === 'test') db.update(agents).set({ skills: [gwt.id] }).where(eq(agents.id, a.id)).run()
  if (a.roleKey === 'pm') db.update(agents).set({ skills: [sec.id] }).where(eq(agents.id, a.id)).run()
}
createChannel(deps, 'u_yj', proj.id, { name: '技术选型', description: '跨需求的架构与技术方案讨论，结论沉淀到知识库「技术规范」' })
addKbText(deps, 'u_hq', proj.id, { name: '招聘合规要求.md', category: '业务规范', text: '# 招聘合规要求\n\n- 年龄、性别、婚育状况、民族、照片不得作为筛选或评分依据。\n- 候选人简历保存期限为 180 天，到期自动删除。\n- 评分结果需要可解释：每一项评分给出简历原文依据。' })
addKbText(deps, 'u_hq', proj.id, { name: '接口规范.md', category: '技术规范', text: '# 接口规范\n\n- RESTful，资源名用复数。\n- 错误返回 { error: { code, message } }。\n- 分页参数 page / pageSize，pageSize 最大 100。\n- 所有写接口记录审计日志。' })

console.log(`种子数据已写入：项目 ${proj.name}，${reqs.length} 个需求`)
console.log(`登录账号：${people.map((p) => `${p.email}（${p.name}）`).join('、')}，密码 ${PASSWORD}`)
void requirements
void eq
db.$client.close()
