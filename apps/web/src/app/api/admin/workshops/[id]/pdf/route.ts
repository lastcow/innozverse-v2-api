import { NextResponse } from 'next/server'
import PDFDocument from 'pdfkit'
import { auth } from '@/auth'
import { prisma } from '@repo/database'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const TZ = 'America/Toronto'

const fmtDate = (d: Date) =>
  d.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: TZ,
  })

const fmtTime = (d: Date) =>
  d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TZ,
  })

const fmtDateTime = (d: Date) =>
  d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: TZ,
    timeZoneName: 'short',
  })

function slugify(s: string) {
  return s.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'workshop'
}

async function renderPdf(buildDoc: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50, bufferPages: true })
    const chunks: Buffer[] = []
    doc.on('data', (c) => chunks.push(c as Buffer))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    try {
      buildDoc(doc)
      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

export async function GET(
  _request: Request,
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
    include: {
      registrations: {
        orderBy: { createdAt: 'asc' },
        include: {
          user: { select: { email: true, fname: true, lname: true } },
          attendees: {
            select: { id: true, name: true, age: true, grade: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
      products: {
        include: { product: { select: { name: true, basePrice: true } } },
      },
    },
  })

  if (!workshop) {
    return NextResponse.json({ error: 'Workshop not found' }, { status: 404 })
  }

  const totalSeats = workshop.registrations.reduce((sum, r) => sum + r.seats, 0)
  const totalAttendees = workshop.registrations.reduce((sum, r) => sum + r.attendees.length, 0)
  const agreedCount = workshop.registrations.filter((r) => r.agreementAcceptedAt).length
  const mediaGrantedCount = workshop.registrations.filter((r) => r.mediaConsentGranted).length

  const pdf = await renderPdf((doc) => {
    const blue = '#4379EE'
    const slate = '#202224'
    const muted = '#6b7280'
    const lightBorder = '#e5e7eb'

    const drawHr = (color = lightBorder) => {
      const y = doc.y + 4
      doc.save().strokeColor(color).lineWidth(0.5)
        .moveTo(doc.page.margins.left, y)
        .lineTo(doc.page.width - doc.page.margins.right, y)
        .stroke().restore()
      doc.moveDown(0.6)
    }

    // ─── Header ───────────────────────────────────────────────────────
    doc.fillColor(blue).fontSize(10).font('Helvetica-Bold')
      .text('INNOZVERSE — WORKSHOP REGISTRATION REPORT', { align: 'left' })
    doc.fillColor(muted).fontSize(8).font('Helvetica')
      .text(`Generated ${fmtDateTime(new Date())}`, { align: 'left' })
    doc.moveDown(0.8)

    doc.fillColor(slate).fontSize(20).font('Helvetica-Bold')
      .text(workshop.title)
    doc.moveDown(0.2)

    if (workshop.description) {
      doc.fillColor(muted).fontSize(10).font('Helvetica')
        .text(workshop.description, { lineGap: 2 })
      doc.moveDown(0.4)
    }
    drawHr()

    // ─── Workshop facts ───────────────────────────────────────────────
    doc.fillColor(slate).fontSize(12).font('Helvetica-Bold').text('Workshop Details')
    doc.moveDown(0.3)

    const facts: Array<[string, string]> = [
      ['Workshop ID', workshop.id],
      ['Status', workshop.isPublished ? 'Published' : 'Draft'],
      ['Start', `${fmtDate(workshop.startDate)} at ${fmtTime(workshop.startDate)}`],
      ['End', `${fmtDate(workshop.endDate)} at ${fmtTime(workshop.endDate)}`],
      ['Capacity', workshop.capacity > 0 ? `${workshop.capacity}` : 'Unlimited'],
      ['Seats booked', String(totalSeats)],
      ['Attendees', String(totalAttendees)],
      ['Registrations', String(workshop.registrations.length)],
      ['Agreements signed', `${agreedCount} of ${workshop.registrations.length}`],
      ['Media consent granted', `${mediaGrantedCount} of ${workshop.registrations.length}`],
    ]

    doc.font('Helvetica').fontSize(10)
    for (const [label, value] of facts) {
      doc.fillColor(muted).text(label, { continued: true, width: 160 })
      doc.fillColor(slate).text('  ' + value)
    }

    if (workshop.products.length > 0) {
      doc.moveDown(0.4)
      doc.fillColor(muted).fontSize(10).font('Helvetica-Bold').text('Required materials:')
      doc.font('Helvetica').fillColor(slate)
      for (const wp of workshop.products) {
        const price = Number(wp.product.basePrice) * wp.quantity
        doc.text(`  • ${wp.product.name}${wp.quantity > 1 ? ` ×${wp.quantity}` : ''}   $${price.toFixed(2)}`)
      }
    }

    doc.moveDown(0.6)
    drawHr()

    // ─── Registrations ────────────────────────────────────────────────
    doc.fillColor(slate).fontSize(12).font('Helvetica-Bold')
      .text(`Registrations (${workshop.registrations.length})`)
    doc.moveDown(0.4)

    if (workshop.registrations.length === 0) {
      doc.fillColor(muted).fontSize(10).font('Helvetica-Oblique')
        .text('No registrations yet.')
      return
    }

    workshop.registrations.forEach((reg, i) => {
      // Soft page break before a registration that would split awkwardly
      if (doc.y > doc.page.height - doc.page.margins.bottom - 160) {
        doc.addPage()
      }

      const name = [reg.user.fname, reg.user.lname].filter(Boolean).join(' ') || null

      // Registration heading
      doc.fillColor(blue).fontSize(11).font('Helvetica-Bold')
        .text(`#${i + 1}  ${name ?? reg.user.email}`)
      if (name) {
        doc.fillColor(muted).fontSize(9).font('Helvetica').text(`  ${reg.user.email}`)
      }
      doc.fillColor(muted).fontSize(9)
        .text(`  Registered ${fmtDateTime(reg.createdAt)}  ·  ${reg.seats} seat${reg.seats === 1 ? '' : 's'}`)
      doc.moveDown(0.3)

      // Attendees
      doc.fillColor(slate).fontSize(10).font('Helvetica-Bold').text('  Attendees:')
      doc.font('Helvetica')
      if (reg.attendees.length === 0) {
        doc.fillColor(muted).font('Helvetica-Oblique')
          .text('    (legacy registration — no attendee names on file)')
        doc.font('Helvetica')
      } else {
        for (const a of reg.attendees) {
          const meta = [a.age != null ? `age ${a.age}` : null, a.grade].filter(Boolean).join(', ')
          doc.fillColor(slate)
            .text(`    • ${a.name}${meta ? `   (${meta})` : ''}`)
        }
      }
      doc.moveDown(0.3)

      // Consent record
      doc.fillColor(slate).fontSize(10).font('Helvetica-Bold').text('  Agreement & Consent:')
      doc.font('Helvetica').fontSize(9).fillColor(slate)
      if (reg.agreementAcceptedAt) {
        const lines: Array<[string, string]> = [
          ['    Status', 'Signed'],
          ['    Version', reg.agreementVersion ?? '—'],
          ['    Signed at', fmtDateTime(reg.agreementAcceptedAt)],
          ['    IP address', reg.agreementIp ?? '—'],
          ['    User agent', reg.agreementUserAgent ?? '—'],
          ['    Photo/video consent', reg.mediaConsentGranted ? 'Granted' : 'Denied — do not photograph'],
        ]
        for (const [label, value] of lines) {
          doc.fillColor(muted).text(label, { continued: true, width: 140 })
          doc.fillColor(slate).text('  ' + value, { lineBreak: true })
        }
      } else {
        doc.fillColor(muted).font('Helvetica-Oblique')
          .text('    No agreement on file (registration predates the consent system).')
        doc.font('Helvetica')
      }

      doc.moveDown(0.5)
      drawHr('#f3f4f6')
    })

    // ─── Footer ───────────────────────────────────────────────────────
    const totalPages = doc.bufferedPageRange().count
    for (let p = 0; p < totalPages; p++) {
      doc.switchToPage(p)
      const bottom = doc.page.height - doc.page.margins.bottom + 15
      doc.fillColor(muted).font('Helvetica').fontSize(8)
        .text(
          `Innozverse · ${workshop.title} · Page ${p + 1} of ${totalPages}`,
          doc.page.margins.left,
          bottom,
          { width: doc.page.width - doc.page.margins.left - doc.page.margins.right, align: 'center', lineBreak: false }
        )
    }
  })

  const filename = `workshop-${slugify(workshop.title)}-${new Date().toISOString().slice(0, 10)}.pdf`

  // Copy into a fresh Uint8Array (non-shared ArrayBuffer) — Node's Buffer
  // uses ArrayBufferLike which TS won't narrow to BlobPart.
  const bytes = Uint8Array.from(pdf)
  const blob = new Blob([bytes], { type: 'application/pdf' })

  return new NextResponse(blob, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(blob.size),
      'Cache-Control': 'no-store',
    },
  })
}
