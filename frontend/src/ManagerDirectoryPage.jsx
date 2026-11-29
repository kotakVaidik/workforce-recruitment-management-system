import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import { MessageSquare, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import api, { apiGet, getApiError } from './api'

const getInitials = (manager) =>
  `${manager?.firstName?.[0] || ''}${manager?.lastName?.[0] || ''}`.toUpperCase() || 'M'

export default function ManagerDirectoryPage({ currentUser }) {
  const navigate = useNavigate()
  const [managers, setManagers] = useState([])
  const [onlineUserIds, setOnlineUserIds] = useState(new Set())
  const [search, setSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openingChatId, setOpeningChatId] = useState('')
  const [selectedManager, setSelectedManager] = useState(null)

  useEffect(() => {
    let active = true
    apiGet('/chat/managers')
      .then(({ data }) => {
        if (active) setManagers(data.data.managers || [])
      })
      .catch((err) => {
        if (active) setError(getApiError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const token = localStorage.getItem('rwm_token')
    const socket = io({
      auth: token ? { token } : undefined,
      withCredentials: true,
    })
    socket.on('chat:online_users', ({ userIds }) => {
      setOnlineUserIds(new Set((userIds || []).map(String)))
    })
    socket.on('chat:presence', ({ userId, isOnline }) => {
      setOnlineUserIds((previous) => {
        const next = new Set(previous)
        if (isOnline) next.add(String(userId))
        else next.delete(String(userId))
        return next
      })
    })
    return () => socket.disconnect()
  }, [])

  const departments = useMemo(
    () => [...new Set(managers.map((manager) => manager.department?.name).filter(Boolean))].sort(),
    [managers],
  )
  const filteredManagers = useMemo(() => {
    const term = search.trim().toLowerCase()
    return managers.filter((manager) => {
      const fullName = `${manager.firstName} ${manager.lastName}`.toLowerCase()
      const matchesSearch = !term
        || fullName.includes(term)
        || manager.email.toLowerCase().includes(term)
      const matchesDepartment = !departmentFilter
        || manager.department?.name === departmentFilter
      return matchesSearch && matchesDepartment
    })
  }, [managers, search, departmentFilter])

  const startChat = async (manager) => {
    setOpeningChatId(String(manager._id))
    try {
      const { data } = await api.post('/chat/conversations/direct', { recipientId: manager._id })
      navigate('/app/chat', { state: { conversation: data.data.conversation } })
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setOpeningChatId('')
    }
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CROSS-DEPARTMENT CONTACTS</p>
          <h1>Manager Directory</h1>
          <p className="page-subtitle">Find and message active Department Managers across the company.</p>
        </div>
      </div>

      <div className="section-toolbar">
        <label className="toolbar-search">
          <Search size={14} />
          <input
            placeholder="Search managers…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          className="toolbar-select"
          value={departmentFilter}
          onChange={(event) => setDepartmentFilter(event.target.value)}
          aria-label="Filter managers by department"
        >
          <option value="">All departments</option>
          {departments.map((department) => <option key={department} value={department}>{department}</option>)}
        </select>
      </div>

      {error ? <div className="error-banner" role="alert">{error}</div> : loading ? (
        <div className="empty-state"><p>Loading managers…</p></div>
      ) : filteredManagers.length ? (
        <div className="table-card">
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Manager</th><th>Designation</th><th>Department</th><th>Contact</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {filteredManagers.map((manager) => {
                  const isOnline = onlineUserIds.has(String(manager._id))
                  const isSelf = String(manager._id) === String(currentUser?._id)
                  return (
                    <tr key={manager._id}>
                      <td>
                        <div className="person-cell">
                          <div className="avatar avatar-table">{getInitials(manager)}</div>
                          <div className="primary-cell">
                            <b>{manager.firstName} {manager.lastName}</b>
                            <small>{isSelf ? 'You' : 'Department Manager'}</small>
                          </div>
                        </div>
                      </td>
                      <td>{manager.designation}</td>
                      <td>{manager.department?.name || 'Unassigned'}</td>
                      <td>{manager.email}</td>
                      <td>
                        <span className="manager-presence">
                          <span className={`online-dot ${isOnline ? 'online' : ''}`} />
                          {isOnline ? 'Online' : 'Offline'}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="button button-secondary" type="button" onClick={() => setSelectedManager(manager)}>
                            View profile
                          </button>
                          <button
                            className="button button-secondary"
                            type="button"
                            disabled={isSelf || openingChatId === String(manager._id)}
                            onClick={() => startChat(manager)}
                          >
                            <MessageSquare size={14} />
                            {openingChatId === String(manager._id) ? 'Opening…' : 'Message'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <h2>No managers found</h2>
          <p>Try changing the search or department filter.</p>
        </div>
      )}

      {selectedManager && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedManager(null) }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="manager-profile-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">MANAGER PROFILE</p>
                <h2 id="manager-profile-title">{selectedManager.firstName} {selectedManager.lastName}</h2>
              </div>
              <button className="icon-button" aria-label="Close profile" onClick={() => setSelectedManager(null)}><X size={18} /></button>
            </div>
            <div className="employee-dashboard-list">
              <div className="employee-dashboard-row"><span>Designation</span><b>{selectedManager.designation}</b></div>
              <div className="employee-dashboard-row"><span>Department</span><b>{selectedManager.department?.name || 'Unassigned'}</b></div>
              <div className="employee-dashboard-row"><span>Email</span><b>{selectedManager.email}</b></div>
              <div className="employee-dashboard-row"><span>Status</span><b>{onlineUserIds.has(String(selectedManager._id)) ? 'Online' : 'Offline'}</b></div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
