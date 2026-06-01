'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Mail, Loader2, Paperclip, X, Users } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { renderWorkshopEmailHtml } from '@/lib/email/workshop-invitation'

interface Recipient {
  email: string
  name: string
}

interface ComposeEmailButtonProps {
  workshopId: string
  defaultSubject: string
  defaultBody: string
  heroImageUrl: string | null
  recipients: Recipient[]
}

const MAX_FILES = 5
const MAX_TOTAL_BYTES = 10 * 1024 * 1024

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function ComposeEmailButton({
  workshopId,
  defaultSubject,
  defaultBody,
  heroImageUrl,
  recipients,
}: ComposeEmailButtonProps) {
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [subject, setSubject] = useState(defaultSubject)
  const [body, setBody] = useState(defaultBody)
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(recipients.map((r) => r.email))
  )
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const hasRecipients = recipients.length > 0

  // Debounce the preview so typing doesn't reload the iframe every keystroke.
  const [previewBody, setPreviewBody] = useState(body)
  useEffect(() => {
    const t = setTimeout(() => setPreviewBody(body), 250)
    return () => clearTimeout(t)
  }, [body])
  const previewHtml = useMemo(
    () => renderWorkshopEmailHtml({ bodyText: previewBody, heroImageUrl }),
    [previewBody, heroImageUrl]
  )

  function resetToDefaults() {
    setSubject(defaultSubject)
    setBody(defaultBody)
    setPreviewBody(defaultBody)
    setSelected(new Set(recipients.map((r) => r.email)))
    setFiles([])
    setError(null)
  }

  function handleOpenChange(next: boolean) {
    if (sending) return
    if (next) resetToDefaults()
    setOpen(next)
  }

  function toggleRecipient(email: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(email)) next.delete(email)
      else next.add(email)
      return next
    })
  }

  const allSelected = selected.size === recipients.length && recipients.length > 0
  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(recipients.map((r) => r.email)))
  }

  function addFiles(incoming: File[]) {
    setError(null)
    const combined = [...files]
    for (const f of incoming) {
      if (combined.some((c) => c.name === f.name && c.size === f.size)) continue
      combined.push(f)
    }
    if (combined.length > MAX_FILES) {
      setError(`You can attach at most ${MAX_FILES} files.`)
      return
    }
    const total = combined.reduce((s, f) => s + f.size, 0)
    if (total > MAX_TOTAL_BYTES) {
      setError('Attachments exceed the 10 MB total limit.')
      return
    }
    setFiles(combined)
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx))
    setError(null)
  }

  const canSend =
    !sending && !!subject.trim() && !!body.trim() && selected.size > 0

  async function handleSend() {
    if (!canSend) return
    setSending(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('subject', subject)
      fd.append('body', body)
      fd.append('recipients', JSON.stringify([...selected]))
      files.forEach((f) => fd.append('attachments', f))

      const res = await fetch(`/api/admin/workshops/${workshopId}/send-email`, {
        method: 'POST',
        body: fd,
      })
      const data = await res.json().catch(() => ({}))

      if (res.ok) {
        const failedNote = data.failed > 0 ? ` (${data.failed} failed)` : ''
        toast.success(
          `Email sent to ${data.sent} ${data.sent === 1 ? 'family' : 'families'}${failedNote}`
        )
        setOpen(false)
      } else {
        setError(data.error || 'Failed to send email')
      }
    } catch {
      setError('Failed to send email')
    } finally {
      setSending(false)
    }
  }

  const totalBytes = files.reduce((s, f) => s + f.size, 0)

  return (
    <>
      <button
        type="button"
        onClick={() => handleOpenChange(true)}
        disabled={!hasRecipients}
        title={hasRecipients ? 'Compose and send an email to registered families' : 'No registrations to email yet'}
        className="inline-flex items-center gap-2 rounded-xl bg-[#4379EE] hover:bg-[#3568d4] text-white font-medium px-4 py-2 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Mail className="w-4 h-4" />
        Send Email
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-5xl w-[95vw] p-0 gap-0 flex flex-col max-h-[90vh] rounded-2xl overflow-hidden">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-100 text-left">
            <DialogTitle className="text-xl font-bold text-[#202224]">Send workshop email</DialogTitle>
            <DialogDescription>
              Preview and edit the message, choose who receives it, and attach files. Each
              recipient gets their own email.
            </DialogDescription>
          </DialogHeader>

          <div className="grid lg:grid-cols-2 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
            {/* Compose form */}
            <div className="p-6 space-y-5 lg:overflow-y-auto lg:border-r border-gray-100">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-[#202224]">Subject</label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={200}
                  placeholder="Email subject"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-[#202224]">Message</label>
                <Textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={12}
                  maxLength={20000}
                  className="font-mono text-xs leading-relaxed resize-y min-h-[220px]"
                  placeholder="Email body"
                />
                <p className="text-xs text-gray-400">
                  Plain text. Blank lines separate paragraphs. Brand header, hero image, and
                  footer are added automatically.
                </p>
              </div>

              {/* Recipients */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-[#202224] flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-gray-400" />
                    Recipients ({selected.size}/{recipients.length})
                  </label>
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="text-xs font-medium text-[#4379EE] hover:underline"
                  >
                    {allSelected ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <div className="max-h-44 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-50">
                  {recipients.map((r) => (
                    <label
                      key={r.email}
                      className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-gray-50"
                    >
                      <Checkbox
                        checked={selected.has(r.email)}
                        onCheckedChange={() => toggleRecipient(r.email)}
                      />
                      <div className="min-w-0">
                        <p className="text-sm text-[#202224] truncate">{r.name || r.email}</p>
                        {r.name && <p className="text-xs text-gray-400 truncate">{r.email}</p>}
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Attachments */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-[#202224] flex items-center gap-1.5">
                  <Paperclip className="w-4 h-4 text-gray-400" />
                  Attachments
                </label>
                {files.length > 0 && (
                  <div className="space-y-1.5">
                    {files.map((f, i) => (
                      <div
                        key={`${f.name}-${f.size}-${i}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 border border-gray-100 px-3 py-2"
                      >
                        <span className="text-sm text-[#202224] truncate">{f.name}</span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-xs text-gray-400">{fmtBytes(f.size)}</span>
                          <button
                            type="button"
                            onClick={() => removeFile(i)}
                            className="w-6 h-6 rounded-md bg-white border border-gray-200 text-gray-400 hover:text-red-500 hover:border-red-200 flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) addFiles(Array.from(e.target.files))
                    e.target.value = ''
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={files.length >= MAX_FILES}
                  className="inline-flex items-center gap-2 rounded-lg border border-dashed border-gray-300 hover:border-[#4379EE] text-sm text-gray-600 px-3 py-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Paperclip className="w-4 h-4" />
                  Add files
                </button>
                <p className="text-xs text-gray-400">
                  Up to {MAX_FILES} files, {fmtBytes(totalBytes)} / 10 MB used.
                </p>
              </div>
            </div>

            {/* Live preview (beside the form on desktop, stacked below on mobile) */}
            <div className="bg-gray-50 p-6 lg:overflow-y-auto border-t lg:border-t-0 border-gray-100">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-3">Preview</p>
              <iframe
                title="Email preview"
                srcDoc={previewHtml}
                sandbox=""
                className="w-full h-[420px] lg:h-[560px] rounded-xl border border-gray-200 bg-white"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm text-red-600 min-h-[20px]">{error}</p>
            <div className="flex items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => handleOpenChange(false)}
                disabled={sending}
                className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSend}
                disabled={!canSend}
                className="inline-flex items-center gap-2 rounded-xl bg-[#4379EE] hover:bg-[#3568d4] text-white font-medium px-5 py-2 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {sending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Mail className="w-4 h-4" />
                    Send to {selected.size}
                  </>
                )}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
