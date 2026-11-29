import { useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, Clock3, MapPin, Pencil, Phone, Plus, Search, Video, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import api, { apiGet, getApiError } from './api'

const meetingStatuses = ['Scheduled', 'Completed', 'Cancelled']
const meetingModes = ['In-person', 'Phone', 'Video']

function localDateTimeValue(value) {
  const date = value ? new Date(value) : new Date(Date.now() + 60 * 60 * 1000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function formatMeetingDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function attendeeName(user) {
  return [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email || 'Unknown'
}

function MeetingForm({ employees, initial, currentUser, submitting, onCancel, onSubmit }) {
  const organizerId = typeof initial?.createdBy === 'object'
    ? initial.createdBy._id
    : initial?.createdBy || currentUser._id
  const [values, setValues] = useState(() => {
    const defaultStart = new Date(Date.now() + 60 * 60 * 1000)
    const defaultEnd = new Date(defaultStart.getTime() + 60 * 60 * 1000)
    const initialParticipants = (initial?.participants || [])
      .map((participant) => typeof participant === 'string' ? participant : participant._id)
      .filter((participantId) => participantId !== organizerId)
    return {
      title: initial?.title || '',
      agenda: initial?.agenda || '',
      startAt: localDateTimeValue(initial?.startAt || defaultStart),
      endAt: localDateTimeValue(initial?.endAt || defaultEnd),
      mode: initial?.mode || 'In-person',
      meetingLink: initial?.meetingLink || '',
      location: initial?.location || '',
      participants: initialParticipants,
    }
  })

  const change = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }))
  }

  const changeParticipants = (event) => {
    const participants = Array.from(event.target.selectedOptions, (option) => option.value)
    setValues((current) => ({ ...current, participants }))
  }

  const submit = (event) => {
    event.preventDefault()
    onSubmit(values)
  }

  return (
    <form className="form-stack meeting-form" onSubmit={submit}>
      <div className="form-grid">
        <label className="form-field">
          <span>Meeting title</span>
          <input required maxLength={150} value={values.title} onChange={change('title')} />
        </label>
        <label className="form-field">
          <span>Meeting type</span>
          <select value={values.mode} onChange={change('mode')}>
            {meetingModes.map((mode) => <option key={mode}>{mode}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Starts</span>
          <input required type="datetime-local" value={values.startAt} onChange={change('startAt')} />
        </label>
        <label className="form-field">
          <span>Ends</span>
          <input required type="datetime-local" min={values.startAt} value={values.endAt} onChange={change('endAt')} />
        </label>
        {values.mode === 'Video' && (
          <label className="form-field">
            <span>Meeting link</span>
            <input required type="url" maxLength={500} value={values.meetingLink} onChange={change('meetingLink')} placeholder="https://" />
          </label>
        )}
        {values.mode === 'In-person' && (
          <label className="form-field">
            <span>Location</span>
            <input required maxLength={250} value={values.location} onChange={change('location')} />
          </label>
        )}
        <label className="form-field meeting-agenda">
          <span>Agenda</span>
          <textarea maxLength={3000} value={values.agenda} onChange={change('agenda')} />
        </label>
        <label className="form-field meeting-attendees">
          <span>Invite employees</span>
          <select required multiple value={values.participants} onChange={changeParticipants} size={Math.min(Math.max(employees.length, 3), 6)}>
            {employees
              .filter((employee) => employee.user?._id !== organizerId)
              .map((employee) => (
                <option key={employee.user._id} value={employee.user._id}>
                  {attendeeName(employee.user)} · {employee.employeeId}
                </option>
              ))}
          </select>
          <small>Use Ctrl or Command to select multiple attendees. You’ll be added as the organizer.</small>
        </label>
      </div>
      {employees.length === 0 && <p className="form-footnote">No active employees are available to invite.</p>}
      <div className="page-actions">
        <button className="button button-primary" type="submit" disabled={submitting || employees.length === 0}>
          {submitting ? 'Saving…' : initial ? 'Save changes' : 'Schedule meeting'}
        </button>
        <button className="button button-secondary" type="button" onClick={onCancel} disabled={submitting}>Cancel</button>
      </div>
    </form>
  )
}

export default function MeetingPage({ user }) {
  const canManage = ['super_admin', 'hr_manager', 'department_manager'].includes(user.role)
  const canManageAll = ['super_admin', 'hr_manager'].includes(user.role)
  const [meetings, setMeetings] = useState([])
  const [employees, setEmployees] = useState([])
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [loadedRequestKey, setLoadedRequestKey] = useState('')
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editingMeetingId, setEditingMeetingId] = useState('')
  const [saving, setSaving] = useState(false)
  const requestKey = JSON.stringify([page, statusFilter, dateFilter, search, refresh])

  useEffect(() => {
    let active = true
    const params = { page, limit: 10 }
    if (statusFilter) params.status = statusFilter
    if (dateFilter) {
      const start = new Date(`${dateFilter}T00:00:00`)
      const end = new Date(start)
      end.setDate(end.getDate() + 1)
      params.startAtFrom = start.toISOString()
      params.startAtTo = end.toISOString()
    }
    if (search) params.search = search
    apiGet('/meetings', { params })
      .then(({ data }) => {
        if (!active) return
        setMeetings(data.data.meetings || [])
        setPagination(data.data.pagination || { page: 1, totalPages: 1, total: 0 })
        setError('')
      })
      .catch((err) => {
        if (active) setError(getApiError(err))
      })
      .finally(() => {
        if (active) setLoadedRequestKey(requestKey)
      })
    return () => { active = false }
  }, [page, statusFilter, dateFilter, search, refresh, requestKey])

  useEffect(() => {
    if (!canManage) return undefined
    let active = true
    const loadEmployees = async () => {
      const { data } = await apiGet('/employees', { params: { page: 1, limit: 100 } })
      const firstPage = data.data
      const otherPages = await Promise.all(
        Array.from({ length: Math.max(firstPage.pagination.totalPages - 1, 0) }, (_, index) =>
          apiGet('/employees', { params: { page: index + 2, limit: 100 } }),
        ),
      )
      const allEmployees = [
        ...(firstPage.employees || []),
        ...otherPages.flatMap((response) => response.data.data.employees || []),
      ]
      if (active) setEmployees(allEmployees.filter((employee) => employee.employmentStatus === 'Active' && employee.user?.isActive))
    }
    loadEmployees().catch((err) => {
      if (active) toast.error(getApiError(err))
    })
    return () => { active = false }
  }, [canManage])

  const saveMeeting = async (values) => {
    setSaving(true)
    try {
      const requestValues = {
        ...values,
        startAt: new Date(values.startAt).toISOString(),
        endAt: new Date(values.endAt).toISOString(),
      }
      if (editingMeetingId) {
        const existingMeeting = meetings.find((meeting) => meeting._id === editingMeetingId)
        const organizerId = typeof existingMeeting?.createdBy === 'object'
          ? existingMeeting.createdBy._id
          : existingMeeting?.createdBy
        const existingParticipants = (existingMeeting?.participants || [])
          .map((participant) => typeof participant === 'string' ? participant : participant._id)
          .filter((participantId) => participantId !== organizerId)
          .sort()
        const selectedParticipants = [...requestValues.participants].sort()
        if (existingParticipants.length === selectedParticipants.length &&
          existingParticipants.every((participantId, index) => participantId === selectedParticipants[index])) {
          delete requestValues.participants
        }
        await api.patch(`/meetings/${editingMeetingId}`, requestValues)
        toast.success('Meeting updated')
        setEditingMeetingId('')
      } else {
        await api.post('/meetings', requestValues)
        toast.success('Meeting scheduled')
        setCreateOpen(false)
        setPage(1)
      }
      setRefresh((current) => current + 1)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setSaving(false)
    }
  }

  const updateMeetingStatus = async (meeting, action) => {
    const isCancel = action === 'cancel'
    if (isCancel && !window.confirm('Cancel this meeting? Invited employees will be notified.')) return
    try {
      await api.patch(`/meetings/${meeting._id}/${action}`)
      toast.success(isCancel ? 'Meeting cancelled' : 'Meeting marked as completed')
      setRefresh((current) => current + 1)
    } catch (err) {
      toast.error(getApiError(err))
    }
  }

  const applySearch = (event) => {
    event.preventDefault()
    setPage(1)
    setSearch(searchDraft.trim())
  }

  const clearForm = () => {
    setCreateOpen(false)
    setEditingMeetingId('')
  }

  const loaded = loadedRequestKey === requestKey

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE</p>
          <h1>Meetings</h1>
          <p className="page-subtitle">
            {canManage ? 'Schedule internal meetings and keep invitees up to date.' : 'Review meetings you’ve been invited to.'}
          </p>
        </div>
        {canManage && (
          <button className="button button-primary" type="button" onClick={() => { setEditingMeetingId(''); setCreateOpen((open) => !open) }}>
            <Plus size={16} /> Schedule meeting
          </button>
        )}
      </div>

      {(createOpen || editingMeetingId) && (
        <section className="panel meeting-form-panel">
          <div className="panel-heading">
            <div>
              <h2>{editingMeetingId ? 'Edit meeting' : 'Schedule a meeting'}</h2>
              <p>Invitees receive an in-app notification when meeting details change.</p>
            </div>
          </div>
          <MeetingForm
            key={editingMeetingId || 'new-meeting'}
            employees={employees}
            initial={meetings.find((meeting) => meeting._id === editingMeetingId)}
            currentUser={user}
            submitting={saving}
            onCancel={clearForm}
            onSubmit={saveMeeting}
          />
        </section>
      )}

      <section className="panel meeting-list-panel">
        <div className="meeting-toolbar">
          <form className="meeting-search" onSubmit={applySearch}>
            <label className="form-field">
              <span>Search meetings</span>
              <div className="meeting-search-input">
                <Search size={16} />
                <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search by title" />
              </div>
            </label>
            <button className="button button-secondary" type="submit">Search</button>
          </form>
          <div className="meeting-filters">
            <label className="form-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value) }}>
                <option value="">All statuses</option>
                {meetingStatuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <label className="form-field">
              <span>Date</span>
              <input type="date" value={dateFilter} onChange={(event) => { setPage(1); setDateFilter(event.target.value) }} />
            </label>
          </div>
        </div>
        <div className="meeting-results-heading">
          <span>{pagination.total} meeting{pagination.total === 1 ? '' : 's'}</span>
          {!loaded && <span>Loading…</span>}
        </div>
        {error && <div className="error-banner"><span>{error}</span><button className="text-link" type="button" onClick={() => setRefresh((current) => current + 1)}>Retry</button></div>}
        {loaded && !error && meetings.length === 0 && (
          <div className="empty-state meeting-empty-state">
            <CalendarDays size={24} />
            <h2>No meetings found</h2>
            <p>{statusFilter || dateFilter || search ? 'Try changing or clearing the filters.' : 'Meetings you organize or are invited to will appear here.'}</p>
          </div>
        )}
        <div className="meeting-list">
          {meetings.map((meeting) => {
            const organizer = typeof meeting.createdBy === 'object' ? meeting.createdBy : null
            const isOrganizer = organizer?._id === user._id
            const canEdit = canManageAll || (canManage && isOrganizer)
            const isEnded = new Date(meeting.endAt) <= new Date()
            const ModeIcon = meeting.mode === 'Video' ? Video : meeting.mode === 'Phone' ? Phone : MapPin
            return (
              <article className="meeting-card" key={meeting._id}>
                {editingMeetingId === meeting._id ? (
                  <MeetingForm
                    key={`edit-${meeting._id}`}
                    employees={employees}
                    initial={meeting}
                    currentUser={user}
                    submitting={saving}
                    onCancel={clearForm}
                    onSubmit={saveMeeting}
                  />
                ) : (
                  <>
                    <div className="meeting-card-heading">
                      <div>
                        <div className="meeting-title-line">
                          <h2>{meeting.title}</h2>
                          <span className={`meeting-status meeting-status-${meeting.status.toLowerCase()}`}>{meeting.status}</span>
                        </div>
                        {meeting.agenda && <p>{meeting.agenda}</p>}
                      </div>
                      <div className="meeting-card-actions">
                        {canEdit && meeting.status === 'Scheduled' && (
                          <button className="button button-secondary button-small" type="button" onClick={() => { setCreateOpen(false); setEditingMeetingId(meeting._id) }}>
                            <Pencil size={14} /> Edit
                          </button>
                        )}
                        {canEdit && meeting.status === 'Scheduled' && (
                          <button className="button button-secondary button-small" type="button" onClick={() => updateMeetingStatus(meeting, 'cancel')}>
                            <XCircle size={14} /> Cancel
                          </button>
                        )}
                        {canEdit && isEnded && meeting.status === 'Scheduled' && (
                          <button className="button button-secondary button-small" type="button" onClick={() => updateMeetingStatus(meeting, 'complete')}>
                            <CheckCircle2 size={14} /> Complete
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="meeting-metadata">
                      <span><CalendarDays size={14} />{formatMeetingDate(meeting.startAt)}</span>
                      <span><Clock3 size={14} />Ends {formatMeetingDate(meeting.endAt)}</span>
                      <span><ModeIcon size={14} />{meeting.location || meeting.mode}</span>
                      {meeting.meetingLink && <a href={meeting.meetingLink} target="_blank" rel="noreferrer"><Video size={14} />Join meeting</a>}
                      <span>Organized by <b>{attendeeName(organizer)}</b></span>
                    </div>
                    <div className="meeting-attendee-list">
                      <b>Attendees</b>
                      {(meeting.participants || []).map((participant) => (
                        <span key={participant._id || participant}>{typeof participant === 'object' ? attendeeName(participant) : 'Attendee'}</span>
                      ))}
                    </div>
                  </>
                )}
              </article>
            )
          })}
        </div>
        {pagination.totalPages > 1 && (
          <div className="task-pagination">
            <button className="button button-secondary button-small" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <span>Page {page} of {pagination.totalPages}</span>
            <button className="button button-secondary button-small" type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
          </div>
        )}
      </section>
    </div>
  )
}
