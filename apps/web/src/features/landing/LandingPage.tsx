import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '../../lib/queries'
import './landing.css'

/**
 * 首页：说明 SpecGate 解决什么问题。
 * 视觉主角是首屏右侧那份“正在过门禁的规约”：加载时检查项逐条通过，最后亮起交付按钮。
 */
export function LandingPage() {
  const s = useSession()
  const authed = Boolean(s.data?.user)
  return (
    <div className="lp h-full overflow-y-auto">
      <header className="lp-nav">
        <div className="lp-wrap flex h-16 items-center gap-6">
          <Link to="/" className="flex items-center gap-2">
            <span className="lp-mark">SG</span>
            <span className="text-[15px] font-semibold tracking-tight">SpecGate</span>
          </Link>
          <nav className="hidden gap-6 text-[13.5px] text-[var(--lp-slate)] md:flex">
            <a href="#flow">工作方式</a>
            <a href="#spec">规约</a>
            <a href="#gate">门禁</a>
            <a href="#agents">智能体</a>
          </nav>
          <span className="flex-1" />
          {authed ? (
            <Link to="/app" className="lp-btn lp-btn-ink">进入工作台</Link>
          ) : (
            <>
              <Link to="/login" className="text-[13.5px] text-[var(--lp-slate)] hover:text-[var(--lp-ink)]">登录</Link>
              <Link to="/login" className="lp-btn lp-btn-ink">开始使用</Link>
            </>
          )}
        </div>
      </header>

      <section className="lp-wrap grid items-center gap-14 pb-24 pt-16 lg:grid-cols-[1fr_520px]">
        <div>
          <h1 className="lp-h1">
            先把需求讲清楚，
            <br />
            再交给 AI 去做。
          </h1>
          <p className="lp-lead mt-7">
            AI 端到端开发最容易出偏差的地方，不在写代码，而在动手之前。SpecGate 让产品、设计、开发、测试和智能体在同一份规约上讨论，逐项过门禁，签核后再交给编码智能体实现，最后对照验收标准验收。
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link to={authed ? '/app' : '/login'} className="lp-btn lp-btn-ink lp-btn-lg">{authed ? '进入工作台' : '登录试用'}</Link>
            <a href="#flow" className="lp-btn lp-btn-line lp-btn-lg">看看怎么工作</a>
          </div>
          <p className="mt-5 text-[12.5px] text-[var(--lp-faint)]">演示账号 huangqing@example.com，密码 specgate123</p>
        </div>
        <GateDemo />
      </section>

      <section id="flow" className="lp-band">
        <div className="lp-wrap py-24">
          <h2 className="lp-h2">人的精力放在两端</h2>
          <p className="lp-p mt-3 max-w-[620px]">中间的实现交给智能体，前置讨论和最后的验收由人把关。前面讲得越清楚，中间越不需要人插手。</p>
          <div className="lp-flow mt-12">
            {[
              ['前置 · 人与智能体讨论', '需求、设计、技术方案、验收标准在需求空间里讨论成形。智能体起草提案，签核人采纳；规约逐项通过门禁。', 'lp-flow-human'],
              ['中间 · 智能体实现', '规约包交给编码智能体，按验收标准拆解任务、写代码、跑用例，逐条回传证据。产物冻结，不再变动。', 'lp-flow-ai'],
              ['后置 · 人验收', '对照每条验收标准的证据，在测试环境体验抽查。打回时记录偏差归因，写回知识库，下一次规约会参考。', 'lp-flow-human'],
            ].map(([t, d, cls], i) => (
              <div key={t} className={`lp-flow-step ${cls}`}>
                <div className="lp-flow-n">{i + 1}</div>
                <div className="text-[15px] font-semibold">{t}</div>
                <p className="lp-p mt-2 text-[13.5px]">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="spec" className="lp-wrap py-24">
        <div className="grid gap-14 lg:grid-cols-[360px_1fr]">
          <div>
            <h2 className="lp-h2">一份规约，五个部分</h2>
            <p className="lp-p mt-3">每个部分有自己的负责人和签核人。条目带编号，讨论里用 #R2、#AC1 引用，点一下就定位到原文。所有修改协同进行，版本可以回滚。</p>
            <p className="lp-p mt-4">规约很少从零开始：可以挂上相似需求的历史规约、知识库文档和涉及的代码库，智能体起草时一并参考。</p>
          </div>
          <div className="lp-doc">
            {[
              ['需求规格', '背景、业务规则、范围外', 'R1  简历上传支持 PDF、Word，单个文件不超过 10 MB', 'Steve 起草 · 产品签核'],
              ['设计稿', '线框图、视觉稿、图上标注', 'D1  简历列表页 v3 · 2 条标注已解决 · 已定稿', '设计师上传 · 设计签核'],
              ['技术方案', '影响范围、接口契约、AI 实现边界', '接口契约  POST /resumes/score，错误码 4001 文件过大', 'James 基于代码库起草 · 开发签核'],
              ['验收标准', 'Given / When / Then 与体验抽查', 'AC1  上传 11 MB 文件时接口返回 4001', 'Kent 补全 · 测试签核'],
              ['待确认', '没有结论的问题', 'Q2  评分阈值由谁配置？', '全部关闭才能通过门禁'],
            ].map(([t, sub, ex, who]) => (
              <div key={t} className="lp-doc-row">
                <div>
                  <div className="text-[14px] font-semibold">{t}</div>
                  <div className="text-[12.5px] text-[var(--lp-faint)]">{sub}</div>
                </div>
                <div className="lp-doc-ex">{ex}</div>
                <div className="text-right text-[12.5px] text-[var(--lp-slate)]">{who}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="gate" className="lp-band">
        <div className="lp-wrap py-24">
          <div className="grid gap-14 lg:grid-cols-[1fr_1fr]">
            <div>
              <h2 className="lp-h2">门禁按风险分级</h2>
              <p className="lp-p mt-3">每个需求标一个分级。分级越高，交给智能体之前要满足的条件越多。规则、签核、覆盖率自动检查；安全评审这类事项由指定的人确认；特殊情况可以豁免，但必须写原因并留档。</p>
              <ul className="lp-list mt-6">
                <li><b>L1 全自动</b>小改动，规则清楚、验收全自动即可交付</li>
                <li><b>L2 规约驱动</b>常规需求，技术方案与验收标准都要签核</li>
                <li><b>L3 人工主导</b>体验或风险敏感，设计稿必须定稿并签核</li>
              </ul>
            </div>
            <table className="lp-matrix">
              <thead>
                <tr><th>检查项</th><th>L1</th><th>L2</th><th>L3</th></tr>
              </thead>
              <tbody>
                {[
                  ['规则达成共识、无模糊词', 'r', 'r', 'r'],
                  ['待确认问题清零', 'r', 'r', 'r'],
                  ['设计稿定稿', '', 's', 'r'],
                  ['接口契约', '', 'r', 'r'],
                  ['AI 实现边界', 's', 'r', 'r'],
                  ['验收标准覆盖每条规则', 'r', 'r', 'r'],
                  ['可自动验证比例', '100%', '90%', '80%'],
                  ['各方签核', 'r', 'r', 'r'],
                ].map(([k, ...v]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    {v.map((x, i) => <td key={i}>{x === 'r' ? <span className="lp-dot lp-dot-r" title="必须" /> : x === 's' ? <span className="lp-dot lp-dot-s" title="建议" /> : x ? <span className="text-[12px]">{x}</span> : <span className="text-[var(--lp-faint)]">–</span>}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4}><span className="lp-dot lp-dot-r" /> 必须　<span className="lp-dot lp-dot-s" /> 建议　– 不检查</td></tr></tfoot>
            </table>
          </div>
        </div>
      </section>

      <section id="agents" className="lp-wrap py-24">
        <h2 className="lp-h2">智能体只提案，人来拍板</h2>
        <p className="lp-p mt-3 max-w-[640px]">每个智能体负责一部分规约，改动以提案卡片的形式出现在讨论里，签核人一键采纳或驳回。它们能检索知识库、历史规约和代码库，挂载团队沉淀的技能，每一步在「智能体动态」里都看得到。</p>
        <div className="lp-agents mt-10">
          {[
            ['Steve', '产品', '#3D7BF7', '把讨论和纪要整理成业务规则，没有结论的事项列为待确认'],
            ['Ive', '交互设计', '#C2410C', '对照设计稿检查空态、加载、错误等界面状态是否都有规则'],
            ['James', '开发', '#12A37F', '检索代码库，起草影响范围、接口契约和 AI 实现边界'],
            ['Kent', '测试', '#E5484D', '为每条规则补验收标准，规则变更后同步修改'],
          ].map(([n, r, c, d]) => (
            <div key={n} className="lp-agent">
              <span className="lp-bot" style={{ background: c }} />
              <div>
                <div className="text-[14.5px] font-semibold">{n}<span className="ml-2 text-[12.5px] font-normal text-[var(--lp-faint)]">{r}</span></div>
                <p className="lp-p mt-1 text-[13.5px]">{d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-band">
        <div className="lp-wrap flex flex-col items-start gap-6 py-20 md:flex-row md:items-center">
          <div className="flex-1">
            <h2 className="lp-h2">从一个需求开始</h2>
            <p className="lp-p mt-2">新建项目，邀请团队，把下一个需求放进需求池。</p>
          </div>
          <Link to={authed ? '/app' : '/login'} className="lp-btn lp-btn-ink lp-btn-lg">{authed ? '进入工作台' : '登录试用'}</Link>
        </div>
      </section>
      <footer className="lp-wrap py-8 text-[12.5px] text-[var(--lp-faint)]">SpecGate · 需求规约与 AI 协作平台</footer>
    </div>
  )
}

const CHECKS = ['业务规则已达成共识', '没有模糊词', '待确认问题清零', '设计稿已定稿', '接口契约已定义', '验收标准覆盖全部规则', '三方签核']

/** 首屏主角：一份规约逐项通过门禁 */
function GateDemo() {
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [n, setN] = useState(reduce ? CHECKS.length : 0)
  useEffect(() => {
    if (reduce) return
    let i = 0
    const t = window.setInterval(() => {
      i += 1
      setN(i)
      if (i >= CHECKS.length) window.clearInterval(t)
    }, 420)
    return () => window.clearInterval(t)
  }, [reduce])
  const done = n >= CHECKS.length
  const pct = n / CHECKS.length
  return (
    <div className="lp-card" aria-label="规约门禁示意">
      <div className="flex items-center gap-2 border-b border-[var(--lp-line)] px-5 py-3 text-[12.5px] text-[var(--lp-slate)]">
        <span className="font-semibold text-[var(--lp-ink)]">REQ-12 简历初筛评分</span>
        <span className="ml-auto">L2 规约驱动</span>
      </div>
      <div className="px-5 pb-5 pt-4">
        <div className="lp-rule"><b>R1</b>支持上传 PDF、Word 格式简历，单个文件不超过 10 MB</div>
        <div className="lp-rule"><b>R2</b>按岗位 JD 的必备项和加分项打分（0–100），每项给出简历原文依据</div>
        <div className="lp-rule"><b>R3</b>年龄、性别、婚育状况、照片不参与评分</div>
        <div className="mt-5 flex items-center gap-4">
          <svg width="64" height="64" viewBox="0 0 36 36" className="shrink-0">
            <circle cx="18" cy="18" r="15" fill="none" stroke="var(--lp-line)" strokeWidth="3" />
            <circle cx="18" cy="18" r="15" fill="none" stroke={done ? 'var(--lp-pass)' : 'var(--lp-ink)'} strokeWidth="3" strokeLinecap="round" strokeDasharray="94.2" strokeDashoffset={94.2 * (1 - pct)} transform="rotate(-90 18 18)" style={{ transition: 'stroke-dashoffset .4s ease, stroke .3s' }} />
            <text x="18" y="21" textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--lp-ink)">{n}/{CHECKS.length}</text>
          </svg>
          <ul className="grid flex-1 grid-cols-1 gap-1 text-[12.5px] sm:grid-cols-2">
            {CHECKS.map((c, i) => (
              <li key={c} className={`lp-check ${i < n ? 'is-on' : ''}`}><i />{c}</li>
            ))}
          </ul>
        </div>
        <button tabIndex={-1} className={`lp-handoff ${done ? 'is-on' : ''}`}>{done ? '门禁通过 · 交付 AI 实现' : '门禁检查中'}</button>
      </div>
    </div>
  )
}
