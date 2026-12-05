import { z } from 'zod'

export const LoginZ = z.object({ email: z.string().email(), password: z.string().min(1) })
export const CreateProjectZ = z.object({
  name: z.string().min(1).max(60),
  description: z.string().max(200).default(''),
  color: z.string().default('#1F2329'),
  abbr: z.string().max(2).optional(),
  withDefaultAgents: z.boolean().default(true),
})
export const CreateFeatureZ = z.object({
  name: z.string().min(1).max(80),
  goal: z.string().default(''),
  scope: z.string().default(''),
  metric: z.string().default(''),
  iteration: z.string().nullable().default(null),
})
export const CreateReqZ = z.object({
  title: z.string().min(1).max(120),
  description: z.string().default(''),
  featureId: z.string().nullable().default(null),
  priority: z.enum(['P0', 'P1', 'P2']).default('P1'),
  level: z.enum(['L1', 'L2', 'L3']).default('L2'),
  iteration: z.string().nullable().default(null),
  startDiscussion: z.boolean().default(false),
})
export const PostMessageZ = z.object({
  body: z.string().max(10000).default(''),
  quotes: z.array(z.object({ label: z.string(), text: z.string().max(2000) })).max(10).default([]),
  attachmentIds: z.array(z.string()).max(10).default([]),
  kbRefs: z.array(z.string()).max(10).default([]),
  replyTo: z.string().nullable().default(null),
})
export const RejectProposalZ = z.object({ reason: z.string().max(500).default('') })
export const SignoffZ = z.object({ artifact: z.enum(['spec', 'tech', 'ac', 'ux', 'design']) })
export const TicketZ = z.object({ docName: z.string().regex(/^req:[\w-]+$/) })
