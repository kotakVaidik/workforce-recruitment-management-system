import { useEffect, useState } from 'react'
import { ArrowRight, CalendarDays, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import api, { apiGet, getApiError } from './api'

const taskStatuses = ['To Do', 'In Progress', 'Under Review', 'Completed']
const priorities = ['Low', 'Medium', 'High', 'Urgent']

function isTaskOverdue(task) {
  if (task.status === 'Completed') return false
  const dueDate = new Date(task.dueDate)
  dueDate.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return dueDate < today
}

function displayDate(value) {
  return value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))
    : '—'
}

function displayName(user) {
  return [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Unknown'
}

function TaskForm({ employees, initial, submitting, onCancel, onSubmit }) {
  const [values, setValues] = useState(() => ({
    title: initial?.title || '',
    description: initial?.description || '',
    assignedTo: initial?.assignedTo?._id || '',
    priority: initial?.priority || 'Medium',
    startDate: dateInputValue(initial?.startDate),
    dueDate: dateInputValue(initial?.dueDate),
  }))

  const change = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }))
  }

  const submit = (event) => {
    event.preventDefault()
    onSubmit(values)
  }

  return (
    <form className="form-stack task-form" onSubmit={submit}>
      <div className="form-grid">
        <label className="form-field">
          <span>Task title</span>
          <input required maxLength={150} value={values.title} onChange={change('title')} />
        </label>
        <label className="form-field">
          <span>Assigned employee</span>
          <select required value={values.assignedTo} onChange={change('assignedTo')}>
            <option value="">Select an employee</option>
            {employees.map((employee) => (
              <option value={employee._id} key={employee._id}>
                {displayName(employee.user)} · {employee.employeeId}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field task-form-description">
          <span>Description</span>
          <textarea required maxLength={3000} value={values.description} onChange={change('description')} />
        </label>
        <label className="form-field">
          <span>Priority</span>
          <select value={values.priority} onChange={change('priority')}>
            {priorities.map((priority) => <option key={priority}>{priority}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Start date</span>
          <input required type="date" value={values.startDate} onChange={change('startDate')} />
        </label>
        <label className="form-field">
          <span>Due date</span>
          <input
            required
            type="date"
            min={values.startDate || undefined}
            value={values.dueDate}
            onChange={change('dueDate')}
          />
        </label>
      </div>
      <div className="page-actions">
        <button className="button button-primary" type="submit" disabled={submitting || employees.length === 0}>
          {submitting ? 'Saving…' : initial ? 'Save changes' : 'Assign task'}
        </button>
        <button className="button button-secondary" type="button" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
      {employees.length === 0 && <p className="form-footnote">No active employees are available to assign.</p>}
    </form>
  )
}

function dateInputValue(value) {
  return value ? new Date(value).toISOString().slice(0, 10) : ''
}

export default function TaskPage({ user, initialStatus = '' }) {
  const canManage = ['super_admin', 'hr_manager', 'department_manager'].includes(user.role)
  const [tasks, setTasks] = useState([])
  const [employees, setEmployees] = useState([])
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState(initialStatus)
  const [dueDateFilter, setDueDateFilter] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [loadedRequestKey, setLoadedRequestKey] = useState('')
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState('')
  const [savingTaskId, setSavingTaskId] = useState('')
  const [progressTaskId, setProgressTaskId] = useState('')
  const [progressDraft, setProgressDraft] = useState({ status: 'In Progress', progress: 0, note: '' })
  const [reviewTaskId, setReviewTaskId] = useState('')
  const [reviewFeedback, setReviewFeedback] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const requestKey = JSON.stringify([page, statusFilter, dueDateFilter, search, refresh])

  useEffect(() => {
    let active = true
    const params = { page, limit: 10 }
    if (statusFilter) params.status = statusFilter
    if (dueDateFilter) params.dueDate = dueDateFilter
    if (search) params.search = search
    apiGet('/tasks', { params })
      .then(({ data }) => {
        if (!active) return
        setTasks(data.data.tasks || [])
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
  }, [page, statusFilter, dueDateFilter, search, refresh, requestKey])

  useEffect(() => {
    if (!canManage) return undefined
    let active = true
    const loadEmployees = async () => {
      const { data } = await apiGet('/employees', { params: { page: 1, limit: 100 } })
      const firstPage = data.data
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(firstPage.pagination.totalPages - 1, 0) }, (_, index) =>
          apiGet('/employees', { params: { page: index + 2, limit: 100 } }),
        ),
      )
      const employees = [
        ...(firstPage.employees || []),
        ...remainingPages.flatMap((response) => response.data.data.employees || []),
      ]
      if (active) setEmployees(employees.filter((employee) => employee.employmentStatus === 'Active'))
    }
    loadEmployees().catch((err) => {
      if (active) toast.error(getApiError(err))
    })
    return () => { active = false }
  }, [canManage])

  const createTask = async (values) => {
    setCreating(true)
    try {
      await api.post('/tasks', values)
      toast.success('Task assigned successfully')
      setCreateOpen(false)
      setPage(1)
      setRefresh((current) => current + 1)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setCreating(false)
    }
  }

  const editTask = async (taskId, values) => {
    setSavingTaskId(taskId)
    try {
      await api.patch(`/tasks/${taskId}`, values)
      toast.success('Task updated')
      setEditingTaskId('')
      setRefresh((current) => current + 1)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setSavingTaskId('')
    }
  }

  const saveProgress = async (taskId) => {
    setSavingTaskId(taskId)
    try {
      await api.patch(`/tasks/${taskId}/progress`, {
        ...progressDraft,
        progress: Number(progressDraft.progress),
      })
      toast.success(progressDraft.status === 'Under Review' ? 'Task submitted for review' : 'Progress saved')
      setProgressTaskId('')
      setRefresh((current) => current + 1)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setSavingTaskId('')
    }
  }

  const reviewTask = async (taskId, status) => {
    if (status === 'In Progress' && !reviewFeedback.trim()) {
      toast.error('Add feedback before returning the task')
      return
    }
    setReviewing(true)
    try {
      await api.patch(`/tasks/${taskId}/review`, { status, feedback: reviewFeedback })
      toast.success(status === 'Completed' ? 'Task approved' : 'Task returned to the employee')
      setReviewTaskId('')
      setReviewFeedback('')
      setRefresh((current) => current + 1)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setReviewing(false)
    }
  }

  const applySearch = (event) => {
    event.preventDefault()
    setPage(1)
    setSearch(searchDraft.trim())
  }

  const startProgressEdit = (task) => {
    setProgressTaskId(task._id)
    setProgressDraft({
      status: 'In Progress',
      progress: task.progress,
      note: '',
    })
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PEOPLE OPERATIONS</p>
          <h1>{initialStatus === 'Under Review' ? 'Task Reviews' : 'Task Management'}</h1>
          <p className="page-subtitle">
            {canManage ? 'Assign work and review your department’s progress.' : 'Track your assigned work and submit completed tasks for review.'}
          </p>
        </div>
        {canManage && (
          <button className="button button-primary" type="button" onClick={() => setCreateOpen((open) => !open)}>
            <Plus size={16} /> Assign a task
          </button>
        )}
      </div>

      {createOpen && (
        <section className="panel task-form-panel">
          <div className="panel-heading">
            <div><h2>Assign a task</h2><p>The employee’s department is assigned automatically.</p></div>
          </div>
          <TaskForm
            employees={employees}
            submitting={creating}
            onCancel={() => setCreateOpen(false)}
            onSubmit={createTask}
          />
        </section>
      )}

      <section className="panel task-list-panel">
        <div className="task-toolbar">
          <form className="task-search" onSubmit={applySearch}>
            <label className="form-field">
              <span>Search tasks</span>
              <div className="task-search-input">
                <Search size={16} />
                <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search by title" />
              </div>
            </label>
            <button className="button button-secondary" type="submit">Search</button>
          </form>
          <div className="task-filters">
            <label className="form-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value) }}>
                <option value="">All statuses</option>
                {taskStatuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <label className="form-field">
              <span>Due date</span>
              <input type="date" value={dueDateFilter} onChange={(event) => { setPage(1); setDueDateFilter(event.target.value) }} />
            </label>
          </div>
        </div>
        <div className="task-results-heading">
          <span>{pagination.total} task{pagination.total === 1 ? '' : 's'}</span>
          {loadedRequestKey !== requestKey && <span>Loading…</span>}
        </div>

        {error && <div className="error-banner"><span>{error}</span><button className="text-link" type="button" onClick={() => setRefresh((current) => current + 1)}>Retry</button></div>}
        {loadedRequestKey === requestKey && !error && tasks.length === 0 && (
          <div className="empty-state task-empty-state">
            <CalendarDays size={24} />
            <h2>No tasks found</h2>
            <p>{statusFilter || dueDateFilter || search ? 'Try changing or clearing the filters.' : 'Assigned tasks will appear here.'}</p>
          </div>
        )}

        <div className="task-list">
          {tasks.map((task) => {
            const overdue = isTaskOverdue(task)
            const assigneeName = displayName(task.assignedTo?.user)
            return (
              <article className="task-card" key={task._id}>
                {editingTaskId === task._id ? (
                  <TaskForm
                    key={`edit-${task._id}`}
                    initial={task}
                    employees={employees}
                    submitting={savingTaskId === task._id}
                    onCancel={() => setEditingTaskId('')}
                    onSubmit={(values) => editTask(task._id, values)}
                  />
                ) : (
                  <>
                    <div className="task-card-heading">
                      <div>
                        <div className="task-title-line">
                          <h2>{task.title}</h2>
                          {overdue && <span className="task-overdue-label">Overdue</span>}
                        </div>
                        <p>{task.description}</p>
                      </div>
                      <div className="task-status-stack">
                        <span className={`task-priority task-priority-${task.priority.toLowerCase()}`}>{task.priority}</span>
                        <span className={`status-pill status-${task.status.toLowerCase().replace(/[\s_-]/g, '')}`}>{task.status}</span>
                      </div>
                    </div>
                    <div className="task-metadata">
                      <span>Assigned to <b>{assigneeName}</b></span>
                      <span>By <b>{displayName(task.assignedBy)}</b></span>
                      <span>Department <b>{task.department?.name || '—'}</b></span>
                      <span>Starts <b>{displayDate(task.startDate)}</b></span>
                      <span>Due <b>{displayDate(task.dueDate)}</b></span>
                    </div>
                    <div className="task-progress-heading"><span>Progress</span><b>{task.progress}%</b></div>
                    <progress className="task-progress-bar" max="100" value={task.progress} aria-label={`${task.title} progress`} />
                    {task.reviewFeedback && (
                      <div className="task-feedback"><b>Manager feedback</b><p>{task.reviewFeedback}</p></div>
                    )}
                    {task.updates?.length > 0 && (
                      <details className="task-history">
                        <summary>Progress notes ({task.updates.length})</summary>
                        <div className="task-update-list">
                          {task.updates.slice(-5).reverse().map((update) => (
                            <div className="task-update" key={update._id}>
                              <div><b>{displayName(update.author)}</b><small>{displayDate(update.createdAt)}</small></div>
                              <p>{update.message || `${update.status} · ${update.progress}%`}</p>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    {canManage && task.status !== 'Completed' && (
                      <div className="page-actions task-card-actions">
                        <button className="button button-secondary" type="button" onClick={() => setEditingTaskId(task._id)}>
                          Edit task
                        </button>
                      </div>
                    )}

                    {!canManage && task.status !== 'Completed' && task.status !== 'Under Review' && (
                      <div className="task-action-panel">
                        {progressTaskId === task._id ? (
                          <form className="form-stack" onSubmit={(event) => { event.preventDefault(); saveProgress(task._id) }}>
                            <div className="form-grid">
                              <label className="form-field">
                                <span>Update status</span>
                                <select
                                  value={progressDraft.status}
                                  onChange={(event) => setProgressDraft((current) => ({
                                    ...current,
                                    status: event.target.value,
                                    progress: event.target.value === 'Under Review' ? 100 : current.progress,
                                  }))}
                                >
                                  <option>In Progress</option>
                                  <option>Under Review</option>
                                </select>
                              </label>
                              <label className="form-field">
                                <span>Progress (%)</span>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  required
                                  value={progressDraft.progress}
                                  disabled={progressDraft.status === 'Under Review'}
                                  onChange={(event) => setProgressDraft((current) => ({ ...current, progress: event.target.value }))}
                                />
                              </label>
                              <label className="form-field task-form-description">
                                <span>Progress note</span>
                                <textarea maxLength={1000} value={progressDraft.note} onChange={(event) => setProgressDraft((current) => ({ ...current, note: event.target.value }))} />
                              </label>
                            </div>
                            <div className="page-actions">
                              <button className="button button-primary" type="submit" disabled={savingTaskId === task._id}>
                                {savingTaskId === task._id ? 'Saving…' : 'Save update'}
                              </button>
                              <button className="button button-secondary" type="button" onClick={() => setProgressTaskId('')}>Cancel</button>
                            </div>
                          </form>
                        ) : (
                          <button className="button button-secondary" type="button" onClick={() => startProgressEdit(task)}>
                            Update progress
                          </button>
                        )}
                      </div>
                    )}

                    {canManage && task.status === 'Under Review' && (
                      <div className="task-action-panel">
                        {reviewTaskId === task._id ? (
                          <div className="form-stack">
                            <label className="form-field">
                              <span>Feedback</span>
                              <textarea maxLength={1000} value={reviewFeedback} onChange={(event) => setReviewFeedback(event.target.value)} />
                            </label>
                            <div className="page-actions">
                              <button className="button button-primary" type="button" disabled={reviewing} onClick={() => reviewTask(task._id, 'Completed')}>
                                Approve completion
                              </button>
                              <button className="button button-secondary" type="button" disabled={reviewing} onClick={() => reviewTask(task._id, 'In Progress')}>
                                Return for changes
                              </button>
                              <button className="text-link" type="button" onClick={() => setReviewTaskId('')}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <button className="button button-primary" type="button" onClick={() => { setReviewTaskId(task._id); setReviewFeedback(task.reviewFeedback || '') }}>
                            Review submission <ArrowRight size={14} />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </article>
            )
          })}
        </div>

        {pagination.totalPages > 1 && (
          <div className="task-pagination">
            <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <span>Page {page} of {pagination.totalPages}</span>
            <button className="button button-secondary" type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
          </div>
        )}
      </section>
    </div>
  )
}
