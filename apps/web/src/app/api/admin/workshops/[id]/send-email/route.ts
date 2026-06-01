import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@repo/database'
import { sendEmail, type EmailAttachment } from '@/lib/email/send'
import { renderWorkshopEmailHtml } from '@/lib/email/workshop-invitation'
import { getRecipientEmailSet } from '@/lib/email/recipient-users'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
// Bulk sends can take a while; give the function room (matches the API app).
export const maxDuration = 300

const MAX_ATTACHMENTS = 5
const MAX_TOTAL_BYTES = 10 * 1024 * 1024 // 10 MB across all attachments
const MAX_REQUEST_BYTES = 11 * 1024 * 1024 // attachment budget + multipart overhead
const MAX_SUBJECT = 200
const MAX_BODY = 20_000

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const role = (session.user as { role?: string }).role
  if (role !== 'ADMIN' && role !== 'SYSTEM') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const workshop = await prisma.workshop.findUnique({
    where: { id: params.id },
  })

  if (!workshop) {
    return NextResponse.json({ error: 'Workshop not found' }, { status: 404 })
  }

  // "non-expire" guard: never email about a workshop that has already ended.
  if (workshop.endDate.getTime() < Date.now()) {
    return NextResponse.json(
      { error: 'This workshop has already ended; invitation emails can only be sent for upcoming workshops.' },
      { status: 400 }
    )
  }

  // Reject oversized uploads before buffering the whole body into memory.
  // (Browsers always set Content-Length for FormData; an absent/garbage value
  // parses to NaN and is allowed through to the per-file caps below.)
  const declaredLength = Number(request.headers.get('content-length') ?? '')
  if (declaredLength > MAX_REQUEST_BYTES) {
    return NextResponse.json(
      { error: 'Request too large. Attachments must total under 10 MB.' },
      { status: 413 }
    )
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const subject = String(form.get('subject') ?? '').trim()
  const body = String(form.get('body') ?? '').trim()

  if (!subject) {
    return NextResponse.json({ error: 'Subject is required.' }, { status: 400 })
  }
  if (subject.length > MAX_SUBJECT) {
    return NextResponse.json({ error: `Subject must be ${MAX_SUBJECT} characters or fewer.` }, { status: 400 })
  }
  if (!body) {
    return NextResponse.json({ error: 'Message body is required.' }, { status: 400 })
  }
  if (body.length > MAX_BODY) {
    return NextResponse.json({ error: 'Message body is too long.' }, { status: 400 })
  }

  // Valid recipients are all eligible accounts in the system (this is a
  // system-wide invitation, not limited to workshop registrants). Selected
  // recipients must be a subset — an admin can only narrow, never email
  // arbitrary addresses.
  const validEmails = await getRecipientEmailSet()

  let requested: unknown
  try {
    requested = JSON.parse(String(form.get('recipients') ?? '[]'))
  } catch {
    return NextResponse.json({ error: 'Invalid recipients.' }, { status: 400 })
  }
  if (!Array.isArray(requested)) {
    return NextResponse.json({ error: 'Invalid recipients.' }, { status: 400 })
  }

  const recipients = Array.from(
    new Set(
      requested
        .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
        .filter((e) => validEmails.has(e))
    )
  )

  if (recipients.length === 0) {
    return NextResponse.json(
      { error: 'No valid recipients selected. Recipients must be active innoZverse accounts.' },
      { status: 400 }
    )
  }

  // Collect attachments (the only File entries are under the "attachments" key).
  const attachments: EmailAttachment[] = []
  let totalBytes = 0
  for (const entry of form.getAll('attachments')) {
    if (typeof entry === 'string') continue
    const file = entry as File
    if (file.size === 0) continue
    totalBytes += file.size
    if (attachments.length >= MAX_ATTACHMENTS) {
      return NextResponse.json({ error: `At most ${MAX_ATTACHMENTS} attachments are allowed.` }, { status: 400 })
    }
    if (totalBytes > MAX_TOTAL_BYTES) {
      return NextResponse.json({ error: 'Attachments exceed the 10 MB total limit.' }, { status: 400 })
    }
    const data = Buffer.from(await file.arrayBuffer())
    attachments.push({ filename: file.name || 'attachment', data })
  }

  // Server renders the trusted hero image from the workshop record (not the
  // client), then wraps the admin-edited body in the branded shell.
  const images = Array.isArray(workshop.imageUrls) ? (workshop.imageUrls as string[]) : []
  const html = renderWorkshopEmailHtml({ bodyText: body, heroImageUrl: images[0] ?? null })

  // Send individually (each recipient gets their own message — no shared To/BCC
  // leak) but with bounded concurrency so large sends don't run strictly serial
  // and risk the function timeout.
  const CONCURRENCY = 5
  let sent = 0
  const failures: { email: string; error: string }[] = []

  for (let start = 0; start < recipients.length; start += CONCURRENCY) {
    const batch = recipients.slice(start, start + CONCURRENCY)
    const results = await Promise.all(
      batch.map((email) =>
        sendEmail({ to: email, subject, html, attachments }).then((r) => ({ email, r }))
      )
    )
    for (const { email, r } of results) {
      if (r.success) {
        sent++
      } else {
        failures.push({ email, error: r.error || 'Unknown error' })
        console.error(
          `Failed to send workshop email to ${email} for workshop ${workshop.id}:`,
          r.error
        )
      }
    }
  }

  if (sent === 0) {
    return NextResponse.json(
      {
        error: failures[0]?.error || 'Failed to send emails.',
        sent,
        failed: failures.length,
        total: recipients.length,
      },
      { status: 502 }
    )
  }

  return NextResponse.json({
    sent,
    failed: failures.length,
    total: recipients.length,
  })
}
