// Workshop email — admin composes (and can edit) a freeform message in the
// "Send Email" dialog, which is rendered into a branded HTML shell and sent
// individually to the selected innoZverse accounts (system-wide, not limited
// to workshop registrants).
//
// Two pure functions, usable on BOTH server and client (no server-only imports):
//   - buildDefaultInvitationBody(): the default editable plain-text message,
//     with the workshop's facts substituted in. Pre-fills the compose textarea.
//   - renderWorkshopEmailHtml(): wraps any (edited) body text in the branded
//     HTML shell. The send route uses it to build the email; the compose dialog
//     uses the SAME function to render a byte-accurate <iframe> preview.

// innoZverse runs from a single physical studio, so the venue is a constant
// (the Workshop model has no location field). Override in one place if it moves.
export const WORKSHOP_LOCATION = '2 W Main Street, Frostburg'

export interface InvitationContext {
  workshopTitle: string
  /** Full friendly date, e.g. "This Saturday, May 23" */
  dateDisplay: string
  /** Intro phrasing derived from the start date, e.g. "this Saturday" */
  weekdayPhrase: string
  /** Closing phrasing, e.g. "this weekend" or "this Wednesday" */
  closingPhrase: string
  /** Time range, e.g. "2:00 pm - 3:00 pm" */
  timeDisplay: string
  /** Venue address */
  location: string
}

/**
 * Default editable message body (plain text). This is the marketing template
 * with the workshop's facts filled in; the admin can freely edit it before
 * sending. Kept as plain text so it round-trips cleanly through a <textarea>.
 */
export function buildDefaultInvitationBody(ctx: InvitationContext): string {
  const t = ctx.workshopTitle
  return `Dear Innozverse Families,

We're excited to invite your child to join our ${t} ${ctx.weekdayPhrase}!

In this hands-on workshop, students will build and explore ${t}, powered by multiple energy concepts while developing creativity, engineering skills, and problem-solving abilities through fun STEM activities.

✨ Special Achievement Opportunity
Students who have previously completed the Solar Pig and Salt-Water Race Car workshops will receive the Energy & Drive Certificate after completing the ${t}.

New students are also welcome! If your child has not attended the previous workshops, they can still earn the certificate by completing the other two Energy & Drive workshops at a later time.

🏆 Students who complete the full series and earn the certificate will also be featured on our Achievement Wall to celebrate their accomplishment!

📅 Date: ${ctx.dateDisplay}
📍 Location: ${ctx.location}
⏰ Time: ${ctx.timeDisplay}

Spaces are limited, so we encourage early registration.

We look forward to seeing your young engineer ${ctx.closingPhrase}!

Best regards,
Joy Zheng
Co-founder/President | innoZverse, LLC
📞 +1 (302) 358-1067
🌐 www.innozverse.com`
}

export interface RenderEmailParams {
  /** The (possibly edited) message body as plain text. */
  bodyText: string
  /** Optional hero image shown above the message. Only https?:// is embedded. */
  heroImageUrl?: string | null
}

/**
 * Render a plain-text body into the branded innoZverse HTML email shell.
 * Pure and isomorphic: the send route and the live preview both call this.
 */
export function renderWorkshopEmailHtml({ bodyText, heroImageUrl }: RenderEmailParams): string {
  // Only embed an http(s) absolute URL as the hero. Avoids data:/javascript:/
  // relative URLs some mail clients would otherwise fetch.
  const safeHero =
    heroImageUrl && /^https?:\/\//i.test(heroImageUrl) ? heroImageUrl : null

  const heroHtml = safeHero
    ? `
      <div style="margin:0 0 28px;border-radius:14px;overflow:hidden;">
        <img src="${escapeHtml(safeHero)}" alt="innoZverse workshop"
             style="display:block;width:100%;max-width:100%;height:auto;border:0;" />
      </div>`
    : ''

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:0 auto;padding:40px 20px;">
    <div style="background:white;border-radius:16px;padding:40px;box-shadow:0 1px 3px rgba(0,0,0,0.08);">

      <div style="text-align:center;margin-bottom:28px;">
        <h1 style="color:#202224;font-size:24px;font-weight:700;margin:0;">innoZverse</h1>
      </div>

      ${heroHtml}

      ${bodyToParagraphs(bodyText)}

      <hr style="border:none;border-top:1px solid #e2e8f0;margin:28px 0 16px;" />
      <p style="color:#94a3b8;font-size:12px;text-align:center;margin:0;">
        You&rsquo;re receiving this email because you have an innoZverse account.
      </p>
    </div>
  </div>
</body>
</html>`
}

/**
 * Convert a plain-text body into styled HTML paragraphs. Blank lines separate
 * paragraphs; single newlines become <br>. All text is HTML-escaped, so any
 * markup typed by the admin is shown literally (no injection).
 */
function bodyToParagraphs(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="color:#374151;font-size:15px;line-height:1.7;margin:0 0 16px;">${escapeHtml(block).replace(/\n/g, '<br>')}</p>`
    )
    .join('\n')
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
