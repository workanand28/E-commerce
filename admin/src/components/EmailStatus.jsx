import React, { useEffect, useId, useState } from 'react'
import { toast } from 'react-toastify'
import { MailIcon } from './Icons'
import { adminPost } from '../utils/api'
import { apiError } from '../utils/apiError'
import { when } from '../utils/format'

// Whether shoppers' emails (confirmation links, password resets, order updates) are going
// out, with a test the admin can send. Calm when all is well, amber when something's wrong.
export default function EmailStatus({ token }) {
  const [status, setStatus] = useState(null)
  const [to, setTo] = useState('')
  const [sending, setSending] = useState(false)
  const fieldId = useId()

  useEffect(() => {
    let current = true
    adminPost('/api/admin/email', {}, token)
      .then((data) => {
        if (!current || !data.success) return
        setStatus(data.email)
        setTo((value) => value || data.email.adminEmail || '')
      })
      .catch(() => {})
    return () => { current = false }
  }, [token])

  if (!status) return null

  const sendTest = async (event) => {
    event.preventDefault()
    setSending(true)
    try {
      const data = await adminPost('/api/admin/email/test', { to }, token)
      if (data.email) setStatus((previous) => ({ ...previous, ...data.email }))
      if (data.success) toast.success(data.message)
      else toast.error(data.message)
    } catch (error) {
      toast.error(apiError(error))
    } finally {
      setSending(false)
    }
  }

  const { sending: on, lastError, lastSentAt, service, from } = status
  let title
  let detail
  if (!on) {
    title = "Emails aren't being sent"
    detail = "No email service is set up, so shoppers can't confirm their email to sign in, reset passwords or get order updates. Set USESEND_API_KEY or RESEND_API_KEY, and EMAIL_FROM, on the server; the README shows how."
  } else if (lastError) {
    title = "The last email didn't go out"
    detail = `${lastError.message} (${when(lastError.at)}, "${lastError.subject}")`
  } else {
    title = 'Emails are on'
    detail = `Sent through ${service}${from ? ` from ${from}` : ''}.${lastSentAt ? ` The last one went out ${when(lastSentAt)}.` : ''}`
  }
  const problem = !on || lastError

  return (
    <section
      aria-labelledby={`${fieldId}-title`}
      className={`card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center gap-4 ${problem ? 'border-amber-300 bg-amber-50' : ''}`}
    >
      <div className='flex gap-3 min-w-0 flex-1'>
        <MailIcon className={`w-5 h-5 shrink-0 mt-0.5 ${problem ? 'text-amber-800' : 'text-muted'}`} />
        <div className='min-w-0'>
          <h2 id={`${fieldId}-title`} className={`text-sm font-semibold ${problem ? 'text-amber-900' : ''}`}>{title}</h2>
          <p className={`text-sm mt-0.5 break-words ${problem ? 'text-amber-900' : 'text-muted'}`} role={problem ? 'status' : undefined}>{detail}</p>
        </div>
      </div>
      <form onSubmit={sendTest} className='flex items-center gap-2 lg:w-96 shrink-0'>
        <label htmlFor={fieldId} className='sr-only'>Send a test email to</label>
        <input
          id={fieldId}
          type='email'
          required
          value={to}
          onChange={(event) => setTo(event.target.value)}
          placeholder='you@example.com'
          className='field py-2'
        />
        <button type='submit' disabled={sending} className='btn btn-outline btn-sm whitespace-nowrap'>
          {sending ? 'Sending…' : 'Send test'}
        </button>
      </form>
    </section>
  )
}
