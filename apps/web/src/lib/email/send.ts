import Mailgun from 'mailgun.js'
import FormData from 'form-data'

export interface EmailAttachment {
  filename: string
  data: Buffer
}

interface SendEmailParams {
  to: string | string[]
  subject: string
  html: string
  attachments?: EmailAttachment[]
}

export async function sendEmail(
  params: SendEmailParams
): Promise<{ success: boolean; error?: string }> {
  const apiKey = process.env.MAILGUN_API_KEY
  const domain = process.env.MAILGUN_DOMAIN

  if (!apiKey || !domain) {
    return { success: false, error: 'Email service is not configured.' }
  }

  try {
    const mailgun = new Mailgun(FormData)
    const mg = mailgun.client({ username: 'api', key: apiKey })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const message: Record<string, any> = {
      from: `innoZverse <noreply@${domain}>`,
      to: Array.isArray(params.to) ? params.to : [params.to],
      subject: params.subject,
      html: params.html,
    }
    if (params.attachments?.length) {
      message.attachment = params.attachments.map((a) => ({
        data: a.data,
        filename: a.filename,
      }))
    }

    await mg.messages.create(domain, message)

    return { success: true }
  } catch (error) {
    console.error('Failed to send email:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}
