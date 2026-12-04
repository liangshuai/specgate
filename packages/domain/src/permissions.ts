import type { ArtifactKey, MemberPerm, SignoffKey } from '@specgate/shared'

export type Action =
  | 'message.post'
  | 'artifact.edit'
  | 'req.write'
  | 'proposal.decide'
  | 'signoff'
  | 'project.admin'

export interface Actor {
  perm: MemberPerm
  signoff: SignoffKey | null
}

/** 权限矩阵：artifact 用于判断“对应产物的签核人” */
export function can(actor: Actor, action: Action, artifact?: ArtifactKey | SignoffKey): boolean {
  if (actor.perm === 'admin') return true
  switch (action) {
    case 'message.post':
      return true
    case 'artifact.edit':
    case 'req.write':
      return actor.perm === 'member'
    case 'proposal.decide':
    case 'signoff': {
      if (actor.perm !== 'member' || !artifact) return false
      // 待确认项由需求规格签核人拍板
      const key = artifact === 'questions' ? 'spec' : artifact
      return actor.signoff === key
    }
    case 'project.admin':
      return false
  }
}
