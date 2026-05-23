import { Hono } from 'hono'
import { createHash, randomBytes } from 'crypto'
import bcrypt from 'bcryptjs'
import { prisma } from '@repo/database'

const PASSWORD_RESET_TTL_MIN = 30
const PASSWORD_RESET_MAX_PER_HOUR = 3

const app = new Hono()

function generateResetTokenPair() {
  const raw = randomBytes(32).toString('base64url')
  const hash = createHash('sha256').update(raw).digest('hex')
  return { raw, hash }
}

function hashResetToken(raw: string) {
  return createHash('sha256').update(raw).digest('hex')
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function wrapEmailShell(inner: string) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:560px;margin:0 auto;padding:40px 20px;">
    <div style="background:white;border-radius:16px;padding:40px;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
      <div style="text-align:center;margin-bottom:32px;"><h1 style="color:#202224;font-size:24px;font-weight:700;margin:0;">innoZverse</h1></div>
      ${inner}
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />
      <p style="color:#94a3b8;font-size:12px;text-align:center;margin:0;">&copy; innoZverse. All rights reserved.</p>
    </div>
  </div>
</body></html>`
}

function buildPasswordResetEmail(opts: { userName: string; resetUrl: string; expiresInMinutes: number }) {
  const n = escapeHtml(opts.userName), u = escapeHtml(opts.resetUrl)
  return wrapEmailShell(`
      <div style="margin-bottom:20px;"><span style="background-color:#EEF2FF;border-radius:8px;padding:8px 16px;color:#4379EE;font-size:13px;font-weight:600;display:inline-block;">Password Reset Requested</span></div>
      <h2 style="color:#202224;font-size:20px;font-weight:600;margin:0 0 16px;">Hi ${n},</h2>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px;">We received a request to reset the password for your innoZverse account. Click the button below to choose a new password. This link expires in <strong>${opts.expiresInMinutes} minutes</strong>.</p>
      <div style="text-align:center;margin:32px 0;"><a href="${u}" style="display:inline-block;background-color:#4379EE;color:white;text-decoration:none;padding:12px 32px;border-radius:12px;font-weight:600;font-size:15px;">Reset password</a></div>
      <p style="color:#64748b;font-size:13px;line-height:1.5;margin:0 0 16px;">If the button doesn&rsquo;t work, copy and paste this link into your browser:<br><span style="color:#4379EE;word-break:break-all;font-family:Menlo,monospace;font-size:12px;">${u}</span></p>
      <p style="color:#374151;font-size:14px;line-height:1.6;margin:24px 0 0;background-color:#FEF2F2;border:1px solid #FECACA;border-radius:10px;padding:14px 16px;"><strong>Didn&rsquo;t request this?</strong> You can safely ignore this email &mdash; your password will stay the same.</p>`)
}

function buildOAuthOnlyResetEmail(opts: { userName: string; provider: string; signInUrl: string }) {
  const n = escapeHtml(opts.userName), p = escapeHtml(opts.provider), u = escapeHtml(opts.signInUrl)
  return wrapEmailShell(`
      <div style="margin-bottom:20px;"><span style="background-color:#FEF3C7;border-radius:8px;padding:8px 16px;color:#92400E;font-size:13px;font-weight:600;display:inline-block;">No password to reset</span></div>
      <h2 style="color:#202224;font-size:20px;font-weight:600;margin:0 0 16px;">Hi ${n},</h2>
      <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px;">We received a password reset request for your innoZverse account, but your account uses <strong>${p}</strong> to sign in &mdash; there&rsquo;s no password on file to reset.</p>
      <div style="text-align:center;margin:32px 0;"><a href="${u}" style="display:inline-block;background-color:#4379EE;color:white;text-decoration:none;padding:12px 32px;border-radius:12px;font-weight:600;font-size:15px;">Sign in with ${p}</a></div>
      <p style="color:#374151;font-size:14px;line-height:1.6;margin:24px 0 0;background-color:#FEF2F2;border:1px solid #FECACA;border-radius:10px;padding:14px 16px;"><strong>Didn&rsquo;t request this?</strong> You can safely ignore this email. No changes have been made to your account.</p>`)
}

function prettyProvider(p: string | null | undefined) {
  if (p === 'GOOGLE') return 'Google'
  if (p === 'GITHUB') return 'GitHub'
  return String(p || 'OAuth')
}

async function sendMailgunEmail(opts: { to: string; subject: string; html: string }) {
  const apiKey = process.env.MAILGUN_API_KEY
  const domain = process.env.MAILGUN_DOMAIN
  if (!apiKey || !domain) {
    console.error('Mailgun not configured')
    return { success: false }
  }
  const form = new URLSearchParams()
  form.set('from', `innoZverse <noreply@${domain}>`)
  form.set('to', opts.to)
  form.set('subject', opts.subject)
  form.set('html', opts.html)
  try {
    const resp = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`api:${apiKey}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    })
    if (!resp.ok) {
      console.error('Mailgun send failed', resp.status, await resp.text())
      return { success: false }
    }
    return { success: true }
  } catch (err) {
    console.error('Mailgun send threw:', (err as Error).message)
    return { success: false }
  }
}

// ─── POST /api/v1/auth/forgot-password ───────────────────────────────────────
app.post('/api/v1/auth/forgot-password', async (c) => {
  const generic = () => c.json({
    ok: true,
    message: 'If an account exists for that email, a reset link has been sent.',
  })

  try {
    const body = (await c.req.json().catch(() => ({}))) as { email?: string }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!email || !email.includes('@')) return generic()

    const ip =
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('x-real-ip') ||
      null

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user || user.deletedAt) return generic()

    const webUrl = process.env.NEXT_PUBLIC_WEB_URL || 'https://www.innozverse.com'

    if (!user.passwordHash && user.oauthProvider) {
      const userName = [user.fname, user.lname].filter(Boolean).join(' ') || 'there'
      await sendMailgunEmail({
        to: user.email,
        subject: `Your innoZverse account uses ${prettyProvider(user.oauthProvider)} sign-in`,
        html: buildOAuthOnlyResetEmail({
          userName,
          provider: prettyProvider(user.oauthProvider),
          signInUrl: `${webUrl}/auth/login`,
        }),
      })
      return generic()
    }

    if (user.passwordHash) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)
      const recentCount = await prisma.passwordResetToken.count({
        where: { userId: user.id, createdAt: { gte: oneHourAgo } },
      })
      if (recentCount >= PASSWORD_RESET_MAX_PER_HOUR) return generic()

      const { raw, hash } = generateResetTokenPair()
      const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MIN * 60 * 1000)
      await prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hash, expiresAt, ipAddress: ip },
      })

      const userName = [user.fname, user.lname].filter(Boolean).join(' ') || 'there'
      const resetUrl = `${webUrl}/auth/reset-password?token=${encodeURIComponent(raw)}`

      await sendMailgunEmail({
        to: user.email,
        subject: 'Reset your innoZverse password',
        html: buildPasswordResetEmail({
          userName,
          resetUrl,
          expiresInMinutes: PASSWORD_RESET_TTL_MIN,
        }),
      })
    }

    return generic()
  } catch (error) {
    console.error('Forgot password error:', error)
    return generic()
  }
})

// ─── POST /api/v1/auth/reset-password ────────────────────────────────────────
app.post('/api/v1/auth/reset-password', async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      token?: string
      newPassword?: string
    }
    const rawToken = typeof body.token === 'string' ? body.token : ''
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

    if (!rawToken) {
      return c.json({ error: 'Missing reset token.' }, 400)
    }
    if (newPassword.length < 8) {
      return c.json({ error: 'Password must be at least 8 characters.' }, 400)
    }

    const tokenHash = hashResetToken(rawToken)
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    })

    const now = new Date()
    if (
      !record ||
      record.usedAt ||
      record.expiresAt < now ||
      !record.user ||
      record.user.deletedAt
    ) {
      return c.json(
        { error: 'This reset link is invalid or has expired. Please request a new one.' },
        400
      )
    }

    const passwordHash = await bcrypt.hash(newPassword, 10)

    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      prisma.passwordResetToken.updateMany({
        where: { userId: record.userId, usedAt: null },
        data: { usedAt: now },
      }),
    ])

    return c.json({ ok: true, message: 'Password reset successfully.' })
  } catch (error) {
    console.error('Reset password error:', error)
    return c.json({ error: 'Failed to reset password.' }, 500)
  }
})

export default app
