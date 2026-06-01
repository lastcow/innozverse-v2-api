// Pure date-phrasing helpers for workshop emails. Extracted from the send route
// so the relative-time logic can be unit-tested without the Next.js stack.

/** Calendar date (YYYY-MM-DD) of a moment, in the given IANA timezone. */
export function ymdInTz(d: Date, tz: string): string {
  return d.toLocaleDateString('en-CA', { timeZone: tz })
}

/** Whole calendar days from `a` to `b` (both YYYY-MM-DD strings), DST-safe. */
export function daysBetween(a: string, b: string): number {
  const ms = new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()
  return Math.round(ms / 86_400_000)
}

export interface DatePhrasing {
  /** Date row, e.g. "This Saturday, May 23" / "Saturday, July 18" */
  dateDisplay: string
  /** Intro phrase, e.g. "this Saturday" / "on Saturday, July 18" */
  weekdayPhrase: string
  /** Closing phrase, e.g. "this weekend" / "on July 18" */
  closingPhrase: string
}

/**
 * Friendly date phrasing that stays accurate however far out the workshop is:
 * "This Saturday" only within the current week, "Next Saturday" the week after,
 * and a plain absolute date ("Saturday, July 18") beyond that (or if already in
 * progress). Avoids telling families "this weekend" about a workshop weeks away.
 */
export function datePhrasing(
  daysUntil: number,
  weekday: string,
  monthDay: string,
  isWeekend: boolean
): DatePhrasing {
  if (daysUntil >= 0 && daysUntil <= 6) {
    return {
      dateDisplay: `This ${weekday}, ${monthDay}`,
      weekdayPhrase: `this ${weekday}`,
      closingPhrase: isWeekend ? 'this weekend' : `this ${weekday}`,
    }
  }
  if (daysUntil >= 7 && daysUntil <= 13) {
    return {
      dateDisplay: `Next ${weekday}, ${monthDay}`,
      weekdayPhrase: `next ${weekday}`,
      closingPhrase: isWeekend ? 'next weekend' : `next ${weekday}`,
    }
  }
  return {
    dateDisplay: `${weekday}, ${monthDay}`,
    weekdayPhrase: `on ${weekday}, ${monthDay}`,
    closingPhrase: `on ${monthDay}`,
  }
}
