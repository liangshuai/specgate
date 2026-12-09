import { z } from 'zod'

/* ================= 账号 ================= */

export const PASSWORD_MIN = 8
export const PasswordZ = z
  .string()
  .min(PASSWORD_MIN, `密码至少 ${PASSWORD_MIN} 位`)
  .max(128, '密码过长')
  .refine((s) => /[a-zA-Z]/.test(s) && /\d/.test(s), '密码需同时包含字母和数字')

export const EmailZ = z.string().trim().toLowerCase().email('邮箱格式不正确').max(254)

export const RegisterZ = z.object({
  name: z.string().trim().min(1, '请填写姓名').max(20),
  email: EmailZ,
  password: PasswordZ,
  inviteToken: z.string().optional(),
})
export const PasswordLoginZ = z.object({ email: EmailZ, password: z.string().min(1).max(128) })
export const MfaLoginZ = z.object({ challenge: z.string().min(10), code: z.string().trim().min(6).max(20) })
export const ForgotZ = z.object({ email: EmailZ })
export const ResetZ = z.object({ token: z.string().min(10), password: PasswordZ })

export type OrgRole = 'owner' | 'admin' | 'member' | 'guest'
export const ORG_ROLE_LABEL: Record<OrgRole, string> = { owner: '所有者', admin: '管理员', member: '成员', guest: '访客' }
export const ORG_ROLE_DESC: Record<OrgRole, string> = {
  owner: '全部权限，包括删除组织、转让所有权、强制两步验证',
  admin: '管理成员、邀请、域名与 SSO、审计日志，可进入组织内所有项目',
  member: '可查看组织公开项目，按设置创建项目',
  guest: '只能访问被明确邀请加入的项目',
}

export interface ProviderInfo {
  id: string
  name: string
  kind: 'social' | 'enterprise' | 'dev'
}

export interface AuthConfigDTO {
  providers: ProviderInfo[]
  allowSignup: boolean
  requireEmailVerification: boolean
  devTools: boolean
}

export interface SessionUserDTO {
  id: string
  email: string
  name: string
  initials: string
  avatarUrl: string | null
  emailVerified: boolean
  hasPassword: boolean
  mfaEnabled: boolean
  locale: string
  timezone: string
  createdAt: number
}

export interface OrgBriefDTO {
  id: string
  slug: string
  name: string
  logoColor: string
  role: OrgRole
}

export interface SessionDTO {
  user: SessionUserDTO | null
  orgs: OrgBriefDTO[]
  currentOrgId: string | null
  /** 当前会话 id，用于在设备列表里标记「本机」 */
  sessionId: string | null
  /** 当前组织要求两步验证而本人未开启 */
  mfaRequired: boolean
  needsEmailVerification: boolean
}

export interface DeviceSessionDTO {
  id: string
  method: string
  userAgent: string
  ip: string
  createdAt: number
  lastSeenAt: number
  current: boolean
}

export interface IdentityDTO {
  id: string
  provider: string
  providerName: string
  email: string | null
  name: string | null
  createdAt: number
  lastUsedAt: number | null
}

export const TOKEN_SCOPES = ['read', 'write'] as const
export type TokenScope = (typeof TOKEN_SCOPES)[number]
export interface ApiTokenDTO {
  id: string
  name: string
  prefix: string
  scopes: TokenScope[]
  expiresAt: number | null
  lastUsedAt: number | null
  lastUsedIp: string | null
  createdAt: number
}

/* ================= 通知 ================= */

export const NOTIFICATION_TYPES = {
  mention: { label: '被提及', desc: '讨论中有人 @ 你或回复了你', inApp: true, email: true },
  signoff: { label: '待签署', desc: '规约就绪，等待你签署', inApp: true, email: true },
  proposal: { label: '待审阅提案', desc: '智能体对你负责的产物提出修改', inApp: true, email: false },
  question: { label: '待澄清问题', desc: '智能体需要你补充信息', inApp: true, email: false },
  acceptance: { label: '待验收', desc: '实现完成，等待验收', inApp: true, email: true },
  org: { label: '组织与成员', desc: '加入组织、角色变更、被移出项目', inApp: true, email: true },
  security: { label: '安全提醒', desc: '新设备登录、密码或两步验证变更', inApp: true, email: true },
} as const
export type NotificationType = keyof typeof NOTIFICATION_TYPES

export interface NotificationDTO {
  id: string
  type: NotificationType
  title: string
  body: string
  link: string | null
  projectId: string | null
  actor: { name: string; initials: string } | null
  readAt: number | null
  createdAt: number
}

export interface AuditEntryDTO {
  id: number
  action: string
  actor: { kind: string; id: string | null; name: string }
  target: string | null
  targetName: string | null
  projectId: string | null
  ip: string | null
  userAgent: string | null
  data: unknown
  createdAt: number
}

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  'auth.login': '登录',
  'auth.login_failed': '登录失败',
  'auth.locked': '账号临时锁定',
  'auth.logout': '退出登录',
  'auth.mfa_failed': '两步验证失败',
  'user.registered': '注册账号',
  'user.email_verified': '验证邮箱',
  'user.email_changed': '更换邮箱',
  'user.password_changed': '修改密码',
  'user.password_reset': '重置密码',
  'user.mfa_enabled': '开启两步验证',
  'user.mfa_disabled': '关闭两步验证',
  'user.recovery_regenerated': '重新生成恢复码',
  'user.identity_linked': '绑定第三方账号',
  'user.identity_unlinked': '解绑第三方账号',
  'session.revoked': '注销设备会话',
  'token.created': '创建访问令牌',
  'token.revoked': '吊销访问令牌',
  'org.created': '创建组织',
  'org.updated': '修改组织设置',
  'org.deleted': '删除组织',
  'org.ownership_transferred': '转让所有权',
  'member.joined': '加入组织',
  'member.role_changed': '变更成员角色',
  'member.removed': '移出组织',
  'member.left': '退出组织',
  'invite.created': '发出邀请',
  'invite.revoked': '撤销邀请',
  'invite.accepted': '接受邀请',
  'domain.added': '添加域名',
  'domain.verified': '验证域名',
  'domain.removed': '移除域名',
  'domain.updated': '修改域名设置',
  'sso.updated': '修改 SSO 配置',
  'project.created': '创建项目',
  'project.joined': '加入项目',
  'project.visibility_changed': '修改项目可见性',
}
