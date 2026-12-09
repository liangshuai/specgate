import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '../../lib/queries'
import './landing.css'

/**
 * 首页。白底 + 橙色主色，绿色只表示“通过”。
 * 首屏右侧是一组产品画面：讨论里的提案、协同中的规约、逐项通过的门禁。
 * 下方每个能力配一张小的产品插图，而不是图标卡片。
 */
export function LandingPage() {
  const authed = Boolean(useSession().data?.user)
  const cta = authed ? "/app" : "/register"
  const [scrolled, setScrolled] = useState(false)
  return (
    <div className="lp h-full overflow-y-auto" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 8)}>
      <header className={`lp-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="lp-wrap flex h-[68px] items-center gap-8">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo />
            <span className="text-[16px] font-semibold tracking-[-0.01em]">SpecGate</span>
          </Link>
          <nav className="hidden gap-7 text-[14px] text-[var(--lp-mute)] md:flex">
            <a href="#why">为什么</a>
            <a href="#product">产品</a>
            <a href="#gate">门禁</a>
            <a href="#loop">沉淀</a>
          </nav>
          <span className="flex-1" />
          {!authed && <Link to="/login" className="hidden text-[14px] text-[var(--lp-mute)] hover:text-[var(--lp-ink)] sm:block">登录</Link>}
          <Link to={cta} className="lp-btn lp-btn-primary">{authed ? '进入工作台' : '免费试用'}</Link>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-glow" aria-hidden />
        <div className="lp-wrap relative grid items-center gap-16 pb-28 pt-20 lg:grid-cols-[minmax(0,1fr)_600px] lg:pt-24">
          <div>
            <div className="lp-badge"><span className="lp-badge-dot" />为 AI 端到端研发设计的规约平台</div>
            <h1 className="lp-h1 mt-7">
              需求讲清楚，
              <br />
              <span className="lp-h1-2">AI 才能做对。</span>
            </h1>
            <p className="lp-lead mt-7">
              产品、设计、开发、测试与智能体在同一份规约上协作。逐项通过门禁后交给编码智能体实现，最后对照验收标准验收——把人的判断集中在开头和结尾。
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <Link to={cta} className="lp-btn lp-btn-primary lp-btn-lg">{authed ? '进入工作台' : '开始试用'}</Link>
              <a href="#product" className="lp-btn lp-btn-ghost lp-btn-lg">看看产品</a>
            </div>
            <div className="mt-12 flex items-center gap-4">
              <div className="flex">
                {[['产', '#F05A23'], ['设', '#E8913A'], ['开', '#2B2F36'], ['测', '#1C835F']].map(([t, c]) => (
                  <span key={t} className="lp-ava" style={{ background: c }}>{t}</span>
                ))}
                <span className="lp-ava lp-ava-bot">AI</span>
              </div>
              <span className="text-[13px] leading-snug text-[var(--lp-mute)]">四种角色 + 智能体<br />在一个空间里把需求谈清楚</span>
            </div>
          </div>
          <HeroScene />
        </div>
      </section>

      <section id="why" className="lp-wrap py-28">
        <div className="max-w-[720px]">
          <div className="lp-kicker">为什么需要前置规约</div>
          <h2 className="lp-h2 mt-4">偏差大多不是代码写错了，而是一开始就没说清楚。</h2>
          <p className="lp-p mt-5">全链路交给 AI 时，需求里的一句模糊表述会被放大成整个功能的偏差。把讨论、评审和验收标准前置，中间才能放心交给智能体。</p>
        </div>
        <div className="lp-pipe mt-16">
          <PipeStage tone="human" step="前置" title="人与智能体一起定规约" items={['需求方案讨论', '设计稿评审', '技术方案评审', '验收标准评审']} />
          <PipeStage tone="ai" step="中间" title="智能体自动实现" items={['按验收标准拆解任务', '编码与自测', '逐条回传验收证据']} />
          <PipeStage tone="human" step="后置" title="人上手验收" items={['对照证据核验', '体验抽查', '偏差归因回流']} />
        </div>
      </section>

      <section id="product" className="lp-soft">
        <div className="lp-wrap py-28">
          <div className="lp-kicker">产品</div>
          <h2 className="lp-h2 mt-4 max-w-[760px]">从一句需求，到一份能交给智能体的规约。</h2>
          <div className="lp-bento mt-14">
            <Tile className="lp-t-wide" title="协同编辑规约" desc="需求规格、设计稿、技术方案、验收标准、待确认五个部分，多人实时编辑，看得到彼此的光标。">
              <MiniEditor />
            </Tile>
            <Tile title="智能体只提案" desc="Steve、James、Kent 起草改动，以提案卡片出现，签核人一键采纳或驳回。">
              <MiniProposal />
            </Tile>
            <Tile title="设计稿与标注" desc="上传多版视觉稿，评审意见直接标在图上，全部解决后定稿。">
              <MiniDesign />
            </Tile>
            <Tile title="基于真实代码" desc="关联代码库后，技术方案的影响范围和接口契约按现有实现起草。">
              <MiniCode />
            </Tile>
            <Tile title="验收有证据" desc="实现完成后每条验收标准都有对应证据，打回时记录偏差归因。">
              <MiniEvidence />
            </Tile>
          </div>
        </div>
      </section>

      <section id="gate" className="lp-wrap py-28">
        <div className="grid items-start gap-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="lg:sticky lg:top-28">
            <div className="lp-kicker">门禁</div>
            <h2 className="lp-h2 mt-4">风险越高，交付前的要求越多。</h2>
            <p className="lp-p mt-5">每个需求标一个分级。规则、签核、覆盖率自动检查；安全评审这类事项由指定的人确认；特殊情况可以豁免，但必须写明原因并留档。</p>
            <div className="mt-8 space-y-3">
              {[
                ['L1', '全自动', '小改动，规则清楚、验收全自动即可交付'],
                ['L2', '规约驱动', '常规需求，技术方案和验收标准都要签核'],
                ['L3', '人工主导', '体验或风险敏感，设计稿必须定稿签核'],
              ].map(([l, n, d]) => (
                <div key={l} className="lp-level">
                  <span className="lp-level-tag">{l}</span>
                  <div><div className="text-[15px] font-semibold">{n}</div><div className="text-[13.5px] text-[var(--lp-mute)]">{d}</div></div>
                </div>
              ))}
            </div>
          </div>
          <GatePanel />
        </div>
      </section>

      <section id="loop" className="lp-soft">
        <div className="lp-wrap py-28">
          <div className="grid items-center gap-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <div className="lp-kicker">越用越准</div>
              <h2 className="lp-h2 mt-4">每一次交付，都让下一份规约更好写。</h2>
              <p className="lp-p mt-5">新规约很少从零开始。把知识库文档、相似需求的历史规约和涉及的代码库挂在需求上，智能体起草时一并参考；验收打回的偏差自动写回知识库。</p>
            </div>
            <div className="lp-loop">
              {[
                ['知识库', '规范、接口文档、会议纪要，全文检索', 'kb'],
                ['历史规约', '每个需求的规约按版本留存', 'spec'],
                ['代码库', '浅克隆建索引，智能体按需检索', 'code'],
                ['偏差记录', '验收打回的原因与归因，自动回流', 'dev'],
              ].map(([t, d, k]) => (
                <div key={k} className={`lp-loop-item lp-loop-${k}`}>
                  <LoopIcon k={k!} />
                  <div>
                    <div className="text-[15px] font-semibold">{t}</div>
                    <div className="lp-loop-d text-[13.5px]">{d}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="lp-wrap py-24">
        <div className="lp-cta">
          <div className="lp-cta-glow" aria-hidden />
          <div className="relative">
            <h2 className="lp-cta-h">把下一个需求，放进需求池。</h2>
            <p className="mt-4 text-[16px] text-white/80">新建项目，邀请团队，和智能体一起把它讲清楚。</p>
          </div>
          <Link to={cta} className="lp-btn lp-btn-white lp-btn-lg relative">{authed ? '进入工作台' : '开始试用'}</Link>
        </div>
      </section>

      <footer className="lp-wrap flex flex-wrap items-center gap-4 border-t border-[var(--lp-line)] py-8 text-[13px] text-[var(--lp-faint)]">
        <span className="flex items-center gap-2"><Logo small />SpecGate</span>
        <span>需求规约与 AI 协作平台</span>
        <span className="flex-1" />
        <span>演示账号 huangqing@example.com / specgate123</span>
      </footer>
    </div>
  )
}

function Logo({ small }: { small?: boolean }) {
  const s = small ? 18 : 28
  return (
    <svg width={s} height={s} viewBox="0 0 28 28" aria-hidden>
      <rect width="28" height="28" rx="8" fill="#F05A23" />
      <path d="M8 9.5h12M8 14h8M8 18.5h5" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M17 18l2 2 3.5-4" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

const CHECKS = ['规则达成共识', '无模糊词', '待确认清零', '设计稿定稿', '接口契约', '验收覆盖全部规则', '三方签核']

function HeroScene() {
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [n, setN] = useState(reduce ? CHECKS.length : 0)
  useEffect(() => {
    if (reduce) return
    let i = 0
    let t = 0
    const start = window.setTimeout(() => {
      t = window.setInterval(() => {
        i += 1
        setN(i)
        if (i >= CHECKS.length) window.clearInterval(t)
      }, 380)
    }, 700)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(t)
    }
  }, [reduce])
  const done = n >= CHECKS.length
  return (
    <div className="lp-scene" aria-label="产品画面示意">
      <div className="lp-win">
        <div className="lp-win-bar">
          <i /><i /><i />
          <span className="ml-3 text-[12px] text-[var(--lp-faint)]">REQ-12 · 简历初筛评分</span>
        </div>
        <div className="lp-win-body">
          <div className="lp-win-side">
            {['需求规格', '设计稿', '技术方案', '验收标准', '待确认'].map((t, i) => (
              <div key={t} className={`lp-win-tab ${i === 0 ? 'is-on' : ''}`}>{t}{i === 3 && <b>3</b>}</div>
            ))}
          </div>
          <div className="px-5 pb-5 pt-4">
            <div className="text-[17px] font-semibold tracking-[-0.01em]">简历初筛评分</div>
            <div className="mt-1 text-[12px] text-[var(--lp-faint)]">业务规则 · 已共识 3 / 3</div>
            <div className="mt-3 space-y-0.5">
              <Rule no="R1" text="支持 PDF、Word 简历，单个文件不超过 10 MB" />
              <Rule no="R2" text="按 JD 必备项与加分项打分（0–100），每项附简历原文依据" />
              <Rule no="R3" text="年龄、性别、婚育状况、照片不参与评分" cursor />
            </div>
            <div className="mt-4 rounded-[10px] border border-[var(--lp-line)] p-3">
              <div className="flex items-center gap-3">
                <Ring n={n} total={CHECKS.length} />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold">{done ? '门禁全部通过' : '门禁检查中'}</div>
                  <div className="text-[11.5px] text-[var(--lp-faint)]">L2 规约驱动 · 必须项 {n}/{CHECKS.length}</div>
                </div>
                <span className={`lp-hand ${done ? 'is-on' : ''}`}>交付 AI 实现</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {CHECKS.map((c, i) => <span key={c} className={`lp-chip ${i < n ? 'is-on' : ''}`}>{c}</span>)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="lp-float lp-float-a">
        <div className="flex items-center gap-2">
          <span className="lp-bot" style={{ background: '#F05A23' }}>S</span>
          <span className="text-[12.5px] font-semibold">Steve</span>
          <span className="text-[11px] text-[var(--lp-faint)]">产品经理 · 提案</span>
        </div>
        <div className="mt-2 rounded-md bg-[#EAF6F0] px-2.5 py-1.5 text-[12px] leading-relaxed text-[#165C43]">+ R4 评分阈值由招聘经理按岗位配置</div>
        <div className="mt-2 flex gap-1.5">
          <span className="lp-mini-btn lp-mini-dark">采纳</span>
          <span className="lp-mini-btn">驳回</span>
        </div>
      </div>

      <div className="lp-float lp-float-b">
        <div className="text-[11px] text-[var(--lp-faint)]">正在编辑</div>
        <div className="mt-1.5 flex items-center">
          {[['黄', '#F05A23'], ['叶', '#2B2F36'], ['林', '#E8913A']].map(([t, c]) => <span key={t} className="lp-ava lp-ava-sm" style={{ background: c }}>{t}</span>)}
          <span className="ml-2 text-[12px] font-medium">3 人在线</span>
        </div>
      </div>
    </div>
  )
}

function Rule({ no, text, cursor }: { no: string; text: string; cursor?: boolean }) {
  return (
    <div className="lp-rule">
      <span className="lp-no">{no}</span>
      <span className="min-w-0">
        {text}
        {cursor && <span className="lp-caret"><span className="lp-caret-name">叶杰</span></span>}
      </span>
      <span className="lp-ok">已共识</span>
    </div>
  )
}

function Ring({ n, total }: { n: number; total: number }) {
  const done = n >= total
  return (
    <svg width="40" height="40" viewBox="0 0 36 36" className="shrink-0">
      <circle cx="18" cy="18" r="14.5" fill="none" stroke="#F1F2F4" strokeWidth="4" />
      <circle cx="18" cy="18" r="14.5" fill="none" stroke={done ? '#1C835F' : '#F05A23'} strokeWidth="4" strokeLinecap="round" strokeDasharray="91.1" strokeDashoffset={91.1 * (1 - n / total)} transform="rotate(-90 18 18)" style={{ transition: 'stroke-dashoffset .35s ease, stroke .3s' }} />
    </svg>
  )
}

function PipeStage({ tone, step, title, items }: { tone: 'human' | 'ai'; step: string; title: string; items: string[] }) {
  return (
    <div className={`lp-stage lp-stage-${tone}`}>
      <div className="flex items-center gap-2">
        <span className="lp-stage-step">{step}</span>
        <span className="lp-stage-who text-[12.5px]">{tone === 'human' ? '人主导' : '智能体主导'}</span>
      </div>
      <div className="relative mt-4 text-[20px] font-semibold tracking-[-0.01em]">{title}</div>
      <ul className="relative mt-5 space-y-2.5">
        {items.map((t) => <li key={t} className="flex items-center gap-2.5 text-[14px]"><i className="lp-tick" />{t}</li>)}
      </ul>
    </div>
  )
}

function Tile({ title, desc, children, className = '' }: { title: string; desc: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`lp-tile ${className}`}>
      <div className="lp-tile-art">{children}</div>
      <div className="px-6 pb-6 pt-5">
        <div className="text-[17px] font-semibold tracking-[-0.01em]">{title}</div>
        <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--lp-mute)]">{desc}</p>
      </div>
    </div>
  )
}

function MiniEditor() {
  return (
    <div className="lp-mini w-full max-w-[560px]">
      <div className="flex items-center gap-1 border-b border-[var(--lp-line)] px-3 py-2">
        {['需求规格', '设计稿', '技术方案', '验收标准'].map((t, i) => <span key={t} className={`rounded-md px-2 py-0.5 text-[11.5px] ${i === 2 ? 'bg-[#F1F2F4] font-semibold' : 'text-[var(--lp-faint)]'}`}>{t}</span>)}
        <span className="ml-auto flex">{[['黄', '#F05A23'], ['叶', '#2B2F36']].map(([t, c]) => <span key={t} className="lp-ava lp-ava-xs" style={{ background: c }}>{t}</span>)}</span>
      </div>
      <div className="space-y-2 px-4 py-3.5 text-[12.5px] leading-relaxed">
        <div className="font-semibold">接口契约</div>
        <div className="font-mono text-[11.5px]"><span className="text-[#F05A23]">POST</span> /resumes/{'{id}'}/score</div>
        <div className="text-[var(--lp-mute)]">返回 score、items[]（每项含 hit、evidence 原文片段）</div>
        <div className="font-semibold">AI 实现边界</div>
        <div className="text-[var(--lp-mute)]"><span className="lp-sel">不修改简历解析服务</span>，评分逻辑放在 scoring 模块<span className="lp-caret lp-caret-dark"><span className="lp-caret-name">叶杰</span></span></div>
      </div>
    </div>
  )
}

function MiniProposal() {
  return (
    <div className="lp-mini w-full max-w-[300px] p-3">
      <div className="flex items-center gap-2 text-[12px]"><span className="lp-bot lp-bot-sm" style={{ background: '#1C835F' }}>K</span><b>Kent</b><span className="ml-auto rounded bg-[#FFF1EA] px-1.5 text-[10.5px] text-[#C2410C]">待确认</span></div>
      <div className="mt-2 text-[11px] text-[var(--lp-faint)]">修改验收标准（覆盖 R1）</div>
      <div className="mt-1 rounded-md bg-[#FDECEC] px-2 py-1.5 text-[11.5px] leading-relaxed text-[#9F2D2D] line-through decoration-[#9F2D2D]/40">Then 上传失败</div>
      <div className="mt-1 rounded-md bg-[#EAF6F0] px-2 py-1.5 text-[11.5px] leading-relaxed text-[#165C43]">Then 返回 4001，提示文件超过 10 MB</div>
      <div className="mt-2.5 flex gap-1.5"><span className="lp-mini-btn lp-mini-dark">采纳</span><span className="lp-mini-btn">驳回</span></div>
    </div>
  )
}

function MiniDesign() {
  return (
    <div className="lp-mini relative w-full max-w-[300px] overflow-hidden">
      <div className="flex items-center gap-1.5 border-b border-[var(--lp-line)] px-2.5 py-1.5 text-[10.5px]">
        <span className="rounded bg-[#2B2F36] px-1.5 text-white">v3</span><span className="text-[var(--lp-faint)]">评分结果页</span>
        <span className="ml-auto rounded bg-[#EAF6F0] px-1.5 text-[#1C835F]">已定稿</span>
      </div>
      <div className="relative bg-[#FAFAFB] p-3">
        <div className="flex gap-2">
          <div className="h-[92px] w-[52px] rounded-md bg-white shadow-sm" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-2/3 rounded bg-[#E7E9EC]" />
            <div className="h-7 rounded-md bg-white shadow-sm" />
            <div className="h-7 rounded-md bg-white shadow-sm" />
            <div className="flex gap-1.5"><div className="h-4 w-12 rounded bg-[#FFE3D6]" /><div className="h-4 w-8 rounded bg-[#E7E9EC]" /></div>
          </div>
        </div>
        <span className="lp-pin" style={{ left: '62%', top: '38%' }}>1</span>
        <span className="lp-pin lp-pin-done" style={{ left: '30%', top: '72%' }}>2</span>
      </div>
    </div>
  )
}

function MiniCode() {
  return (
    <div className="lp-mini lp-mini-code w-full max-w-[300px]">
      <div className="border-b border-white/10 px-3 py-1.5 font-mono text-[10.5px] text-white/50">scoring/ResumeScorer.java</div>
      <pre className="px-3 py-2.5 font-mono text-[11px] leading-[1.7] text-white/80">
        <span className="text-white/35">42 </span><span className="text-[#FF9D6E]">public</span> Score score(Jd jd, Resume r) {'{'}{'\n'}
        <span className="text-white/35">43 </span>  <span className="lp-code-hit">var hits = matchRequired(jd, r);</span>{'\n'}
        <span className="text-white/35">44 </span>  <span className="text-[#FF9D6E]">return</span> weigh(hits, 0.7);{'\n'}
        <span className="text-white/35">45 </span>{'}'}
      </pre>
      <div className="border-t border-white/10 px-3 py-1.5 text-[10.5px] text-white/55">James 检索 matchRequired · 引用于技术方案</div>
    </div>
  )
}

function MiniEvidence() {
  return (
    <div className="lp-mini w-full max-w-[300px] p-3">
      <div className="mb-2 flex items-center text-[11.5px]"><b>验收证据</b><span className="ml-auto text-[var(--lp-faint)]">3 / 3</span></div>
      {[['AC1', '超过 10 MB 返回 4001', 'API'], ['AC2', '每项附原文依据', 'E2E'], ['AC3', '敏感字段不参与评分', 'API']].map(([a, t, m]) => (
        <div key={a} className="flex items-center gap-2 border-t border-[var(--lp-line)] py-1.5 text-[11.5px]">
          <i className="lp-tick lp-tick-green" /><b className="font-mono text-[10.5px]">{a}</b><span className="min-w-0 flex-1 truncate text-[var(--lp-mute)]">{t}</span><span className="rounded bg-[#F1F2F4] px-1 font-mono text-[9.5px]">{m}</span>
        </div>
      ))}
    </div>
  )
}

const GATE: [string, string, ('r' | 's' | '')[]][] = [
  ['G0', '规则达成共识、无模糊词', ['r', 'r', 'r']],
  ['G0', '待确认问题清零', ['r', 'r', 'r']],
  ['G0', '写明范围外', ['s', 'r', 'r']],
  ['G1', '设计稿定稿并签核', ['', 's', 'r']],
  ['G1', '接口契约与 AI 实现边界', ['s', 'r', 'r']],
  ['G1', '安全评审（人工确认）', ['', 's', 'r']],
  ['G2', '验收标准覆盖每条规则', ['r', 'r', 'r']],
  ['G2', '可自动验证比例', ['r', 'r', 'r']],
]

function GatePanel() {
  const stage = { G0: '需求规格', G1: '设计与方案', G2: '验收标准' } as const
  return (
    <div className="lp-gate">
      <div className="grid grid-cols-[1fr_repeat(3,64px)] items-center border-b border-[var(--lp-line)] px-6 py-4 text-[12.5px] font-semibold text-[var(--lp-mute)]">
        <span>检查项</span><span className="text-center">L1</span><span className="text-center">L2</span><span className="text-center">L3</span>
      </div>
      {GATE.map(([g, t, v], i) => (
        <div key={t}>
          {(i === 0 || GATE[i - 1]![0] !== g) && <div className="bg-[#FAFAFB] px-6 py-2 text-[12px] font-semibold text-[var(--lp-mute)]">{g} {stage[g as keyof typeof stage]}</div>}
          <div className="grid grid-cols-[1fr_repeat(3,64px)] items-center border-t border-[var(--lp-line)] px-6 py-3.5 text-[14px]">
            <span>{t}</span>
            {v.map((x, j) => (
              <span key={j} className="flex justify-center">
                {x === 'r' ? <span className="lp-req">必须</span> : x === 's' ? <span className="lp-sug">建议</span> : <span className="text-[var(--lp-faint)]">—</span>}
              </span>
            ))}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3 border-t border-[var(--lp-line)] bg-[#FFF8F4] px-6 py-4 text-[13px]">
        <span className="lp-waive">豁免</span>
        <span className="text-[var(--lp-mute)]">管理员填写原因后可豁免未通过项，原因写入讨论记录</span>
      </div>
    </div>
  )
}

function LoopIcon({ k }: { k: string }) {
  const p = {
    kb: <path d="M6 5.5h7.5a2.5 2.5 0 0 1 2.5 2.5v10.5H8.5A2.5 2.5 0 0 1 6 16V5.5zM16 8h2v10.5" />,
    spec: <><path d="M7 4.5h8l3 3v12H7z" /><path d="M10 11h5M10 14.5h5" /></>,
    code: <path d="M9.5 8 6 12l3.5 4M14.5 8l3.5 4-3.5 4" />,
    dev: <><path d="M5.5 12a6.5 6.5 0 0 1 11.3-4.4M18.5 12a6.5 6.5 0 0 1-11.3 4.4" /><path d="M17 4.5v3.3h-3.3M7 19.5v-3.3h3.3" /></>,
  }[k]
  return (
    <span className="lp-loop-ico">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{p}</svg>
    </span>
  )
}
