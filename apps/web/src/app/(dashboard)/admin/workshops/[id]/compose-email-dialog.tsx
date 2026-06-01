'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Mail, Loader2, Paperclip, X, Users, Search, FileText, AlertTriangle } from 'lucide-react'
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
const MAX_SUBJECT = 200
const MAX_BODY = 20000
const LARGE_SEND = 50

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
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Any change to the recipient set invalidates a pending large-send confirm.
  useEffect(() => {
    setConfirming(false)
  }, [selected])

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return recipients
    return recipients.filter(
      (r) => r.email.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)
    )
  }, [query, recipients])

  function resetToDefaults() {
    setSubject(defaultSubject)
    setBody(defaultBody)
    setPreviewBody(defaultBody)
    setSelected(new Set(recipients.map((r) => r.email)))
    setQuery('')
    setFiles([])
    setError(null)
    setConfirming(false)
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
  function selectAll() {
    setSelected(new Set(recipients.map((r) => r.email)))
  }
  function clearAll() {
    setSelected(new Set())
  }
  function selectFiltered() {
    setSelected((prev) => new Set([...prev, ...filtered.map((r) => r.email)]))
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
    if (combined.reduce((s, f) => s + f.size, 0) > MAX_TOTAL_BYTES) {
      setError('Attachments exceed the 10 MB total limit.')
      return
    }
    setFiles(combined)
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx))
    setError(null)
  }

  const canSend = !sending && !!subject.trim() && !!body.trim() && selected.size > 0
  const totalBytes = files.reduce((s, f) => s + f.size, 0)
  const needsConfirm = selected.size > LARGE_SEND

  function onSendClick() {
    if (!canSend) return
    // Require an explicit second click before blasting a large audience.
    if (needsConfirm && !confirming) {
      setConfirming(true)
      return
    }
    handleSend()
  }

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
          `Email sent to ${data.sent} ${data.sent === 1 ? 'recipient' : 'recipients'}${failedNote}`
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

  return (
    <>
      <button
        type="button"
        onClick={() => handleOpenChange(true)}
        disabled={!hasRecipients}
        title={hasRecipients ? 'Compose and send an invitation email' : 'No accounts to email'}
        className="inline-flex items-center gap-2 rounded-xl bg-[#4379EE] hover:bg-[#3568d4] text-white font-medium px-4 py-2 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Mail className="w-4 h-4" />
        Send Invitation Email
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-5xl w-[96vw] p-0 gap-0 flex flex-col max-h-[92vh] rounded-2xl overflow-hidden">
          {/* Header */}
          <DialogHeader className="px-6 py-5 border-b border-gray-100 text-left space-y-0">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5 text-[#4379EE]" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold text-[#202224]">
                  Send invitation email
                </DialogTitle>
                <DialogDescription className="mt-0.5">
                  Compose and preview the message, choose who receives it, and attach files.
                  Each person gets their own individual email.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Body */}
          <div className="grid lg:grid-cols-2 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
            {/* Compose / configure */}
            <div className="p-6 space-y-6 lg:overflow-y-auto lg:border-r border-gray-100">
              {/* Subject */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-[#202224]">Subject</label>
                  <span className="text-xs text-gray-400">{subject.length}/{MAX_SUBJECT}</span>
                </div>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={MAX_SUBJECT}
                  placeholder="Email subject"
                />
              </div>

              {/* Message */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-[#202224]">Message</label>
                  <span className="text-xs text-gray-400">{body.length}/{MAX_BODY}</span>
                </div>
                <Textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={12}
                  maxLength={MAX_BODY}
                  className="font-mono text-xs leading-relaxed resize-y min-h-[220px]"
                  placeholder="Email body"
                />
                <p className="text-xs text-gray-400">
                  Plain text — blank lines separate paragraphs. The innoZverse header, hero
                  image, and footer are added automatically.
                </p>
              </div>

              {/* Recipients */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-[#202224] flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-gray-400" />
                    Recipients
                    <span className="ml-1 rounded-full bg-[#EEF2FF] text-[#4379EE] text-xs font-semibold px-2 py-0.5">
                      {selected.size} / {recipients.length}
                    </span>
                  </label>
                  <div className="flex items-center gap-3 text-xs font-medium">
                    <button type="button" onClick={selectAll} disabled={allSelected} className="text-[#4379EE] hover:underline disabled:text-gray-300 disabled:no-underline">
                      Select all
                    </button>
                    <button type="button" onClick={clearAll} disabled={selected.size === 0} className="text-gray-500 hover:underline disabled:text-gray-300 disabled:no-underline">
                      Clear
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-gray-200 overflow-hidden">
                  {/* Search */}
                  <div className="relative border-b border-gray-100">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search by name or email"
                      className="w-full pl-9 pr-3 py-2.5 text-sm focus:outline-none placeholder:text-gray-400"
                    />
                  </div>

                  {query.trim() && filtered.length > 0 && (
                    <button
                      type="button"
                      onClick={selectFiltered}
                      className="w-full text-left px-3 py-2 text-xs font-medium text-[#4379EE] bg-blue-50/50 hover:bg-blue-50 border-b border-gray-100"
                    >
                      Select all {filtered.length} matching
                    </button>
                  )}

                  <div className="max-h-52 overflow-y-auto divide-y divide-gray-50">
                    {filtered.length === 0 ? (
                      <p className="px-3 py-6 text-center text-sm text-gray-400">
                        No people match &ldquo;{query}&rdquo;
                      </p>
                    ) : (
                      filtered.map((r) => {
                        const checked = selected.has(r.email)
                        return (
                          <label
                            key={r.email}
                            className={`flex items-center gap-3 px-3 py-2 cursor-pointer transition-colors ${checked ? 'bg-blue-50/40' : 'hover:bg-gray-50'}`}
                          >
                            <Checkbox checked={checked} onCheckedChange={() => toggleRecipient(r.email)} />
                            <div className="w-7 h-7 rounded-full bg-[#4379EE]/10 text-[#4379EE] flex items-center justify-center text-xs font-semibold shrink-0">
                              {(r.name || r.email).charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm text-[#202224] truncate">{r.name || r.email}</p>
                              {r.name && <p className="text-xs text-gray-400 truncate">{r.email}</p>}
                            </div>
                          </label>
                        )
                      })
                    )}
                  </div>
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
                        className="flex items-center gap-2.5 rounded-lg bg-gray-50 border border-gray-100 px-3 py-2"
                      >
                        <FileText className="w-4 h-4 text-gray-400 shrink-0" />
                        <span className="text-sm text-[#202224] truncate flex-1">{f.name}</span>
                        <span className="text-xs text-gray-400 shrink-0">{fmtBytes(f.size)}</span>
                        <button
                          type="button"
                          onClick={() => removeFile(i)}
                          className="w-6 h-6 rounded-md bg-white border border-gray-200 text-gray-400 hover:text-red-500 hover:border-red-200 flex items-center justify-center shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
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
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={files.length >= MAX_FILES}
                    className="inline-flex items-center gap-2 rounded-lg border border-dashed border-gray-300 hover:border-[#4379EE] text-sm text-gray-600 px-3 py-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Paperclip className="w-4 h-4" />
                    Add files
                  </button>
                  <span className="text-xs text-gray-400">
                    {fmtBytes(totalBytes)} / 10 MB · {files.length}/{MAX_FILES}
                  </span>
                </div>
              </div>
            </div>

            {/* Live preview */}
            <div className="bg-gray-50 p-6 lg:overflow-y-auto border-t lg:border-t-0 border-gray-100">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-3">Preview</p>
              <iframe
                title="Email preview"
                srcDoc={previewHtml}
                sandbox=""
                className="w-full h-[420px] lg:h-[600px] rounded-xl border border-gray-200 bg-white"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-gray-100 space-y-3">
            {selected.size > LARGE_SEND && (
              <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                This will send {selected.size} individual emails. Double-check the recipient list.
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-sm text-gray-500">
                {selected.size === 0
                  ? 'No recipients selected'
                  : `Sending to ${selected.size} of ${recipients.length} ${recipients.length === 1 ? 'account' : 'accounts'}`}
              </p>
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
                  onClick={onSendClick}
                  disabled={!canSend}
                  className={`inline-flex items-center gap-2 rounded-xl text-white font-medium px-5 py-2 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    confirming ? 'bg-amber-600 hover:bg-amber-700' : 'bg-[#4379EE] hover:bg-[#3568d4]'
                  }`}
                >
                  {sending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Sending...
                    </>
                  ) : confirming ? (
                    <>
                      <AlertTriangle className="w-4 h-4" />
                      Confirm — send to {selected.size}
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
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
