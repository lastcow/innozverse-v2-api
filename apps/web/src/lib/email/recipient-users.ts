// The audience for workshop invitation emails: every active, non-system account
// in the system (not just workshop registrants). Defined in ONE place so the
// admin page (which offers the recipient list) and the send route (which
// validates the selection) always agree on who is eligible.
//
// Server-only (imports prisma) — never import this from a client component.

import { prisma } from '@repo/database'

const RECIPIENT_WHERE = {
  deletedAt: null,
  role: { not: 'SYSTEM' as const },
  status: { not: 'SUSPENDED' as const },
}

export interface EmailRecipient {
  email: string
  name: string
}

/** Full recipient list for the compose dialog, sorted by name then email. */
export async function listEmailRecipients(): Promise<EmailRecipient[]> {
  const users = await prisma.user.findMany({
    where: RECIPIENT_WHERE,
    select: { email: true, fname: true, lname: true },
    orderBy: [{ fname: 'asc' }, { lname: 'asc' }, { email: 'asc' }],
  })
  return users
    .filter((u) => u.email)
    .map((u) => ({
      email: u.email,
      name: [u.fname, u.lname].filter(Boolean).join(' '),
    }))
}

/** Lowercased set of eligible emails, for validating a submitted selection. */
export async function getRecipientEmailSet(): Promise<Set<string>> {
  const users = await prisma.user.findMany({
    where: RECIPIENT_WHERE,
    select: { email: true },
  })
  return new Set(
    users
      .map((u) => u.email?.trim().toLowerCase())
      .filter((e): e is string => !!e)
  )
}
