import { loadEnv } from '@specgate/config'
import { hashPassword, openDb, projectMembers, runMigrations, users, requirements, eq, count } from '@specgate/db'
import { Bus } from '../realtime/bus.js'
import { consoleLogger, type Deps } from '../deps.js'
import { httpCollabClient } from '../collab-client.js'
import { createProject } from '../services/project.js'
import { createFeature, createRequirement } from '../services/requirement.js'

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
]
for (const p of people) db.insert(users).values({ id: p.id, email: p.email, name: p.name, initials: p.initials, passwordHash: hashPassword(PASSWORD), createdAt: Date.now() }).run()

const proj = createProject(deps, 'u_hq', { name: 'ai-interview', description: 'AI 面试', color: '#1F2329', abbr: 'AI', withDefaultAgents: true })
for (const p of people.slice(1)) db.insert(projectMembers).values({ projectId: proj.id, userId: p.id, role: p.role, perm: p.perm, signoff: p.signoff, joinedAt: Date.now() }).run()

const f1 = createFeature(deps, proj.id, { name: '智能简历初筛', goal: '初筛人效提升 3 倍，标准一致', scope: 'JD 管理、简历解析、打分与建议', metric: '初筛耗时下降 60%；HR 复核推翻率低于 15%', iteration: 'v1.0' })
const f2 = createFeature(deps, proj.id, { name: 'AI 一面', goal: 'AI 完成标准化一面，二面由人负责', scope: '题库、面试过程、面试报告', metric: '一面通过者的二面通过率 ≥ 50%', iteration: 'v1.0' })
createFeature(deps, proj.id, { name: 'AI 二面辅助', goal: '辅助面试官完成二面', scope: '首版不做，v1.2 规划', metric: '面试官准备时间下降 50%', iteration: 'v1.2' })

const reqs = [
  { title: '岗位 JD 管理', featureId: f1.id, priority: 'P0' as const, level: 'L1' as const, description: '维护岗位 JD 的必备项和加分项，供初筛打分使用。' },
  { title: '简历初筛评分', featureId: f1.id, priority: 'P0' as const, level: 'L2' as const, description: '支持上传 PDF、Word 格式简历，单个文件不超过 10 MB。AI 按岗位 JD 的必备项和加分项打分（0–100），每一项给出简历原文中的命中依据。年龄、性别、婚育状况、照片不参与评分。' },
  { title: 'AI 一面题库生成', featureId: f2.id, priority: 'P0' as const, level: 'L2' as const, description: '根据岗位 JD 的每项必备能力生成 2–3 道题，每道题附评分要点，HR 可以增删改。' },
  { title: '面试报告生成', featureId: f2.id, priority: 'P1' as const, level: 'L2' as const, description: '一面结束后 5 分钟内生成结构化面试报告，包含能力维度评分、亮点与风险、原话摘录。' },
]
for (const r of reqs) createRequirement(deps, 'u_hq', proj.id, { ...r, iteration: 'v1.0' })

console.log(`种子数据已写入：项目 ${proj.name}，${reqs.length} 个需求`)
console.log(`登录账号：${people.map((p) => `${p.email}（${p.name}）`).join('、')}，密码 ${PASSWORD}`)
void requirements
void eq
db.$client.close()
