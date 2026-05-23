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

    const leftX = doc.page.margins.left
    const rightX = doc.page.width - doc.page.margins.right
    const contentWidth = rightX - leftX
    const labelColW = 140
    const gap = 8

    // Reset cursor to the left margin (pdfkit leaves x where the last
    // positional text ended, which would otherwise indent subsequent calls).
    const home = () => { doc.x = leftX }

    // Full-width label/value row. Label is fixed-width; value wraps inside
    // whatever space remains to the right margin, growing the row's height.
    const kv = (label: string, value: string, opts?: { indent?: number; labelW?: number }) => {
      const indent = opts?.indent ?? 0
      const lw = opts?.labelW ?? labelColW
      const lx = leftX + indent
      const vx = lx + lw + gap
      const vw = rightX - vx
      const y0 = doc.y
      doc.fillColor(muted).text(label, lx, y0, { width: lw })
      const yAfterLabel = doc.y
      doc.fillColor(slate).text(value, vx, y0, { width: vw })
      const yAfterValue = doc.y
      doc.y = Math.max(yAfterLabel, yAfterValue)
      home()
    }

    const drawHr = (color = lightBorder) => {
      const y = doc.y + 4
      doc.save().strokeColor(color).lineWidth(0.5)
        .moveTo(leftX, y).lineTo(rightX, y)
        .stroke().restore()
      doc.moveDown(0.6)
      home()
    }

    // ─── Header ───────────────────────────────────────────────────────
    doc.fillColor(blue).fontSize(10).font('Helvetica-Bold')
      .text('INNOZVERSE — WORKSHOP REGISTRATION REPORT', leftX, doc.y, { width: contentWidth })
    doc.fillColor(muted).fontSize(8).font('Helvetica')
      .text(`Generated ${fmtDateTime(new Date())}`, { width: contentWidth })
    doc.moveDown(0.8)
    home()

    doc.fillColor(slate).fontSize(20).font('Helvetica-Bold')
      .text(workshop.title, leftX, doc.y, { width: contentWidth })
    doc.moveDown(0.2)
    home()

    if (workshop.description) {
      doc.fillColor(muted).fontSize(10).font('Helvetica')
        .text(workshop.description, leftX, doc.y, { width: contentWidth, lineGap: 2 })
      doc.moveDown(0.4)
      home()
    }
    drawHr()

    // ─── Workshop facts ───────────────────────────────────────────────
    doc.fillColor(slate).fontSize(12).font('Helvetica-Bold')
      .text('Workshop Details', leftX, doc.y, { width: contentWidth })
    doc.moveDown(0.3)
    home()

    doc.font('Helvetica').fontSize(10)
    kv('Workshop ID', workshop.id)
    kv('Status', workshop.isPublished ? 'Published' : 'Draft')
    kv('Start', `${fmtDate(workshop.startDate)} at ${fmtTime(workshop.startDate)}`)
    kv('End', `${fmtDate(workshop.endDate)} at ${fmtTime(workshop.endDate)}`)
    kv('Capacity', workshop.capacity > 0 ? `${workshop.capacity}` : 'Unlimited')
    kv('Seats booked', String(totalSeats))
    kv('Attendees', String(totalAttendees))
    kv('Registrations', String(workshop.registrations.length))
    kv('Agreements signed', `${agreedCount} of ${workshop.registrations.length}`)
    kv('Media consent granted', `${mediaGrantedCount} of ${workshop.registrations.length}`)

    if (workshop.products.length > 0) {
      doc.moveDown(0.4)
      home()
      doc.fillColor(muted).fontSize(10).font('Helvetica-Bold')
        .text('Required materials:', leftX, doc.y, { width: contentWidth })
      doc.font('Helvetica').fillColor(slate)
      for (const wp of workshop.products) {
        const price = Number(wp.product.basePrice) * wp.quantity
        const qty = wp.quantity > 1 ? ` ×${wp.quantity}` : ''
        doc.text(`  • ${wp.product.name}${qty}   $${price.toFixed(2)}`, leftX, doc.y, { width: contentWidth })
      }
      home()
    }

    doc.moveDown(0.6)
    drawHr()

    // ─── Registrations ────────────────────────────────────────────────
    doc.fillColor(slate).fontSize(12).font('Helvetica-Bold')
      .text(`Registrations (${workshop.registrations.length})`, leftX, doc.y, { width: contentWidth })
    doc.moveDown(0.4)
    home()

    if (workshop.registrations.length === 0) {
      doc.fillColor(muted).fontSize(10).font('Helvetica-Oblique')
        .text('No registrations yet.', leftX, doc.y, { width: contentWidth })
      return
    }

    workshop.registrations.forEach((reg, i) => {
      // Soft page break before a registration that would split awkwardly
      if (doc.y > doc.page.height - doc.page.margins.bottom - 160) {
        doc.addPage()
        home()
      }

      const name = [reg.user.fname, reg.user.lname].filter(Boolean).join(' ') || null

      // Registration heading
      doc.fillColor(blue).fontSize(11).font('Helvetica-Bold')
        .text(`#${i + 1}  ${name ?? reg.user.email}`, leftX, doc.y, { width: contentWidth })
      if (name) {
        doc.fillColor(muted).fontSize(9).font('Helvetica')
          .text(reg.user.email, leftX + 16, doc.y, { width: contentWidth - 16 })
      }
      doc.fillColor(muted).fontSize(9)
        .text(
          `Registered ${fmtDateTime(reg.createdAt)}  ·  ${reg.seats} seat${reg.seats === 1 ? '' : 's'}`,
          leftX + 16, doc.y, { width: contentWidth - 16 }
        )
      doc.moveDown(0.3)
      home()

      // Attendees
      doc.fillColor(slate).fontSize(10).font('Helvetica-Bold')
        .text('Attendees', leftX + 16, doc.y, { width: contentWidth - 16 })
      doc.font('Helvetica')
      if (reg.attendees.length === 0) {
        doc.fillColor(muted).font('Helvetica-Oblique')
          .text('(legacy registration — no attendee names on file)',
            leftX + 32, doc.y, { width: contentWidth - 32 })
        doc.font('Helvetica')
      } else {
        for (const a of reg.attendees) {
          const meta = [a.age != null ? `age ${a.age}` : null, a.grade].filter(Boolean).join(', ')
          doc.fillColor(slate)
            .text(`• ${a.name}${meta ? `   (${meta})` : ''}`,
              leftX + 32, doc.y, { width: contentWidth - 32 })
        }
      }
      doc.moveDown(0.3)
      home()

      // Consent record
      doc.fillColor(slate).fontSize(10).font('Helvetica-Bold')
        .text('Agreement & Consent', leftX + 16, doc.y, { width: contentWidth - 16 })
      doc.font('Helvetica').fontSize(9).fillColor(slate)
      if (reg.agreementAcceptedAt) {
        kv('Status', 'Signed', { indent: 32, labelW: 110 })
        kv('Version', reg.agreementVersion ?? '—', { indent: 32, labelW: 110 })
        kv('Signed at', fmtDateTime(reg.agreementAcceptedAt), { indent: 32, labelW: 110 })
        kv('IP address', reg.agreementIp ?? '—', { indent: 32, labelW: 110 })
        kv('User agent', reg.agreementUserAgent ?? '—', { indent: 32, labelW: 110 })
        kv('Photo/video consent',
          reg.mediaConsentGranted ? 'Granted' : 'Denied — do not photograph',
          { indent: 32, labelW: 110 }
        )
      } else {
        doc.fillColor(muted).font('Helvetica-Oblique')
          .text('No agreement on file (registration predates the consent system).',
            leftX + 32, doc.y, { width: contentWidth - 32 })
        doc.font('Helvetica')
      }

      doc.moveDown(0.5)
      home()
      if (i < workshop.registrations.length - 1) {
        drawHr('#f3f4f6')
      }
    })

    // ─── Footer ───────────────────────────────────────────────────────
    const totalPages = doc.bufferedPageRange().count
    for (let p = 0; p < totalPages; p++) {
      doc.switchToPage(p)
      const bottom = doc.page.height - doc.page.margins.bottom + 15
      doc.fillColor(muted).font('Helvetica').fontSize(8)
        .text(
          `Innozverse · ${workshop.title} · Page ${p + 1} of ${totalPages}`,
          leftX, bottom,
          { width: contentWidth, align: 'center', lineBreak: false }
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
