'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { toast } from 'sonner'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { AgreementModal } from './agreement-modal'

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

interface RegisterButtonProps {
  workshopId: string
  isAuthenticated: boolean
  isRegistered: boolean
  isFull: boolean
  isPast: boolean
  availableSeats: number | null // null = unlimited
}

interface AttendeeDraft {
  name: string
  age: string   // kept as string for input control; coerced on submit
  grade: string
}

const emptyAttendee = (): AttendeeDraft => ({ name: '', age: '', grade: '' })

export function RegisterButton({
  workshopId,
  isAuthenticated,
  isRegistered: initialRegistered,
  isFull,
  isPast,
  availableSeats,
}: RegisterButtonProps) {
  const { accessToken } = useAuth()
  const [registered, setRegistered] = useState(initialRegistered)
  const [loading, setLoading] = useState(false)
  const [attendees, setAttendees] = useState<AttendeeDraft[]>([emptyAttendee()])
  const [showAgreement, setShowAgreement] = useState(false)

  const maxSeats = availableSeats ?? 99
  const trimmedNames = useMemo(
    () => attendees.map((a) => a.name.trim()),
    [attendees]
  )
  const allNamesFilled = trimmedNames.every((n) => n.length > 0)
  const validAttendees = useMemo(
    () =>
      attendees
        .map((a) => ({
          name: a.name.trim(),
          age: a.age.trim() ? Number(a.age) : undefined,
          grade: a.grade.trim() || undefined,
        }))
        .filter((a) => a.name.length > 0),
    [attendees]
  )

  if (!isAuthenticated) {
    return (
      <Button asChild size="lg" className="w-full">
        <Link href={`/auth/login?callbackUrl=/workshops/${workshopId}`}>
          Log in to Register
        </Link>
      </Button>
    )
  }

  if (registered) {
    return (
      <Button
        size="lg"
        disabled
        className="w-full bg-green-600 text-white hover:bg-green-600"
      >
        You are Registered
      </Button>
    )
  }

  if (isPast) {
    return (
      <Button size="lg" disabled className="w-full">
        Workshop Ended
      </Button>
    )
  }

  if (isFull) {
    return (
      <Button size="lg" disabled className="w-full">
        Sold Out
      </Button>
    )
  }

  function updateAttendee(index: number, patch: Partial<AttendeeDraft>) {
    setAttendees((prev) => prev.map((a, i) => (i === index ? { ...a, ...patch } : a)))
  }

  function addAttendee() {
    setAttendees((prev) => (prev.length >= maxSeats ? prev : [...prev, emptyAttendee()]))
  }

  function removeAttendee(index: number) {
    setAttendees((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)))
  }

  async function handleRegister(mediaConsentGranted = true) {
    if (validAttendees.length === 0) {
      toast.error('Please enter at least one child’s name.')
      return
    }
    setLoading(true)
    try {
      const res = await fetch(`${apiUrl}/api/v1/workshops/${workshopId}/register`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          attendees: validAttendees,
          mediaConsentGranted,
          agreedAt: new Date().toISOString(),
        }),
      })

      if (res.ok) {
        setRegistered(true)
        const n = validAttendees.length
        toast.success(`Registered ${n} child${n > 1 ? 'ren' : ''}!`)
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || 'Registration failed.')
      }
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const canSubmit = allNamesFilled && validAttendees.length > 0 && !loading

  return (
    <>
      {showAgreement && (
        <AgreementModal
          attendees={validAttendees.map((a) => a.name)}
          onAccept={(mediaConsent) => {
            setShowAgreement(false)
            handleRegister(mediaConsent)
          }}
          onCancel={() => setShowAgreement(false)}
        />
      )}

      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-gray-700">
              Children ({attendees.length})
            </span>
            <span className="text-xs text-gray-400">1 seat per child</span>
          </div>

          <div className="space-y-2">
            {attendees.map((a, i) => (
              <div
                key={i}
                className="rounded-xl border border-gray-200 bg-white p-3 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-gray-400 w-5 shrink-0">
                    {i + 1}.
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="Child's full name"
                    value={a.name}
                    onChange={(e) => updateAttendee(i, { name: e.target.value })}
                    className="flex-1 min-w-0 text-sm rounded-lg border border-gray-200 px-3 py-2 focus:outline-none focus:border-[#4379EE] focus:ring-1 focus:ring-[#4379EE]"
                    maxLength={100}
                  />
                  <button
                    type="button"
                    onClick={() => removeAttendee(i)}
                    disabled={attendees.length === 1}
                    aria-label="Remove child"
                    className="w-8 h-8 rounded-lg border border-gray-200 flex items-center justify-center text-gray-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex gap-2 pl-7">
                  <input
                    type="number"
                    placeholder="Age"
                    min={3}
                    max={18}
                    value={a.age}
                    onChange={(e) => updateAttendee(i, { age: e.target.value })}
                    className="w-20 text-xs rounded-lg border border-gray-200 px-2 py-1.5 focus:outline-none focus:border-[#4379EE]"
                  />
                  <input
                    type="text"
                    placeholder="Grade (optional)"
                    value={a.grade}
                    onChange={(e) => updateAttendee(i, { grade: e.target.value })}
                    maxLength={50}
                    className="flex-1 min-w-0 text-xs rounded-lg border border-gray-200 px-2 py-1.5 focus:outline-none focus:border-[#4379EE]"
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addAttendee}
            disabled={attendees.length >= maxSeats}
            className="mt-2 w-full inline-flex items-center justify-center gap-1.5 text-sm font-medium rounded-lg border border-dashed border-gray-300 text-gray-500 hover:border-[#4379EE] hover:text-[#4379EE] py-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            Add another child
          </button>
        </div>

        <Button
          size="lg"
          className="w-full"
          onClick={() => setShowAgreement(true)}
          disabled={!canSubmit}
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Registering...
            </>
          ) : (
            `Register ${validAttendees.length || ''} ${validAttendees.length === 1 ? 'child' : validAttendees.length > 1 ? 'children' : ''}`.trim()
          )}
        </Button>
      </div>
    </>
  )
}
