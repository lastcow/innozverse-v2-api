// Computes the default email subject/body/hero for a workshop, shared by the
// admin page (to pre-fill the compose dialog). Kept separate from the pure
// renderer so the relative-date logic lives in one place.

import { ymdInTz, daysBetween, datePhrasing } from './workshop-date-phrasing'
import { WORKSHOP_LOCATION, buildDefaultInvitationBody } from './workshop-invitation'

const TZ = 'America/New_York'

export interface WorkshopForEmail {
  id: string
  title: string
  startDate: Date
  endDate: Date
  imageUrls: unknown
}

export interface InvitationDefaults {
  subject: string
  body: string
  heroImageUrl: string | null
}

export function getInvitationDefaults(w: WorkshopForEmail): InvitationDefaults {
  const weekday = w.startDate.toLocaleDateString('en-US', { weekday: 'long', timeZone: TZ })
  const monthDay = w.startDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: TZ })
  const startTime = w.startDate
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ })
    .toLowerCase()
  const endTime = w.endDate
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ })
    .toLowerCase()

  const isWeekend = weekday === 'Saturday' || weekday === 'Sunday'
  const daysUntil = daysBetween(ymdInTz(new Date(), TZ), ymdInTz(w.startDate, TZ))
  const phrasing = datePhrasing(daysUntil, weekday, monthDay, isWeekend)

  const images = Array.isArray(w.imageUrls) ? (w.imageUrls as string[]) : []
  const heroImageUrl = images[0] && /^https?:\/\//i.test(images[0]) ? images[0] : null

  const body = buildDefaultInvitationBody({
    workshopTitle: w.title,
    dateDisplay: phrasing.dateDisplay,
    weekdayPhrase: phrasing.weekdayPhrase,
    closingPhrase: phrasing.closingPhrase,
    timeDisplay: `${startTime} - ${endTime}`,
    location: WORKSHOP_LOCATION,
  })

  return { subject: `You're invited: ${w.title}`, body, heroImageUrl }
}
