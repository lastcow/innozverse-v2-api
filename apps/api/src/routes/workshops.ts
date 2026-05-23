import { Hono } from 'hono'
import { db } from '@repo/database'
import { authMiddleware } from '../middleware/auth'

const AGREEMENT_VERSION = 'MD-STEM-v1-2026-03-26'

const app = new Hono()

// ─── POST /api/v1/workshops/:id/register ────────────────────────────────────
app.post('/api/v1/workshops/:id/register', authMiddleware, async (c) => {
  const userId = c.get('userId') as string
  const workshopId = c.req.param('id')

  const body = await c.req.json<{
    attendees?: Array<{ name?: string; age?: number; grade?: string }>
    mediaConsentGranted?: boolean
    agreedAt?: string   // client-side ISO timestamp (supporting evidence only)
  }>().catch(() => ({}))

  const rawAttendees = Array.isArray(body.attendees) ? body.attendees : []
  const attendees = rawAttendees
    .map((a) => ({
      name: typeof a?.name === 'string' ? a.name.trim() : '',
      age: typeof a?.age === 'number' && Number.isInteger(a.age) ? a.age : null,
      grade: typeof a?.grade === 'string' ? a.grade.trim() : null,
    }))
    .filter((a) => a.name.length > 0)
    .map((a) => ({
      name: a.name.slice(0, 100),
      age: a.age !== null && a.age >= 3 && a.age <= 18 ? a.age : null,
      grade: a.grade ? a.grade.slice(0, 50) : null,
    }))

  if (attendees.length === 0) {
    return c.json({ error: 'At least one attendee name is required.' }, 400)
  }
  if (attendees.length > 50) {
    return c.json({ error: 'Maximum 50 attendees per registration.' }, 400)
  }

  const seats = attendees.length
  const mediaConsentGranted = body.mediaConsentGranted !== false  // default true

  // Extract IP (Cloudflare → Vercel → fallback)
  const ip =
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'unknown'

  const userAgent = c.req.header('user-agent') || null
  const agreementAcceptedAt = new Date()  // server timestamp (authoritative)

  // Fetch workshop
  const workshop = await db.workshop.findUnique({
    where: { id: workshopId },
    select: { id: true, capacity: true, isPublished: true },
  })

  if (!workshop || !workshop.isPublished) {
    return c.json({ error: 'Workshop not found.' }, 404)
  }

  // Check existing registration
  const existing = await db.workshopRegistration.findUnique({
    where: { userId_workshopId: { userId, workshopId } },
  })
  if (existing) {
    return c.json({ error: 'Already registered.' }, 409)
  }

  // Check capacity
  if (workshop.capacity !== null) {
    const takenSeats = await db.workshopRegistration.aggregate({
      where: { workshopId },
      _sum: { seats: true },
    })
    const taken = takenSeats._sum.seats ?? 0
    if (taken + seats > workshop.capacity) {
      return c.json({ error: 'Not enough seats available.' }, 409)
    }
  }

  // Create registration + attendees atomically
  const registration = await db.workshopRegistration.create({
    data: {
      userId,
      workshopId,
      seats,
      agreementAcceptedAt,
      agreementVersion: AGREEMENT_VERSION,
      agreementIp: ip,
      agreementUserAgent: userAgent,
      mediaConsentGranted,
      attendees: { create: attendees },
    },
    include: { attendees: true },
  })

  return c.json({
    success: true,
    registrationId: registration.id,
    seats: registration.seats,
    attendees: registration.attendees,
    agreementVersion: AGREEMENT_VERSION,
    agreementAcceptedAt: agreementAcceptedAt.toISOString(),
    mediaConsentGranted,
  }, 201)
})

// ─── DELETE /api/v1/workshops/:id/register ───────────────────────────────────
app.delete('/api/v1/workshops/:id/register', authMiddleware, async (c) => {
  const userId = c.get('userId') as string
  const workshopId = c.req.param('id')

  const existing = await db.workshopRegistration.findUnique({
    where: { userId_workshopId: { userId, workshopId } },
  })
  if (!existing) {
    return c.json({ error: 'Not registered.' }, 404)
  }

  await db.workshopRegistration.delete({
    where: { userId_workshopId: { userId, workshopId } },
  })

  return c.json({ success: true })
})

// ─── GET /api/v1/workshops/my ────────────────────────────────────────────────
app.get('/api/v1/workshops/my', authMiddleware, async (c) => {
  const userId = c.get('userId') as string

  const registrations = await db.workshopRegistration.findMany({
    where: { userId },
    include: {
      workshop: {
        select: {
          id: true,
          title: true,
          startDate: true,
          endDate: true,
          location: true,
          isPublished: true,
        },
      },
      attendees: {
        select: { id: true, name: true, age: true, grade: true },
        orderBy: { createdAt: 'asc' },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  return c.json({ registrations })
})

export default app
