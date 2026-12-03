import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import { toast } from 'sonner'
import {
  ArrowLeft, Check, CheckCheck, Info, LogOut, MessageSquarePlus,
  Pencil, Reply, Search, Send, Shield, Trash2, UserPlus, Users, X,
} from 'lucide-react'
import api, { apiGet, getApiError } from './api'

const roleLabels = {
  super_admin: 'Super Admin',
  hr_manager: 'HR Manager',
  recruiter: 'Recruiter',
  department_manager: 'Department Manager',
  employee: 'Employee',
}

function getInitials(user) {
  return `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`.toUpperCase() || 'U'
}

function getFullName(user) {
  return [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email || 'User'
}

function formatTime(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(d)
}

function formatShortDate(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return formatTime(value)
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(d)
}

function getOtherDirectMember(conversation, currentUserId) {
  if (!conversation || conversation.type !== 'direct') return null
  return (conversation.members || []).find((m) => String(m._id) !== String(currentUserId)) || null
}

function getConversationTitle(conversation, currentUserId) {
  if (!conversation) return ''
  if (conversation.type === 'group') return conversation.name || 'Untitled Group'
  const other = getOtherDirectMember(conversation, currentUserId)
  return other ? getFullName(other) : 'Direct Message'
}

export default function ChatPage({ currentUser, onUnreadChange }) {
  const currentUserId = String(currentUser?._id || currentUser?.id || '')
  const location = useLocation()
  const navigate = useNavigate()
  const [conversations, setConversations] = useState(() =>
    location.state?.conversation ? [location.state.conversation] : []
  )
  const [activeId, setActiveId] = useState(() => location.state?.conversation?._id || null)
  const [messages, setMessages] = useState([])
  const [loadingConvs, setLoadingConvs] = useState(true)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [convSearch, setConvSearch] = useState('')
  const [msgSearchOpen, setMsgSearchOpen] = useState(false)
  const [msgSearch, setMsgSearch] = useState('')
  const [showInfoPanel, setShowInfoPanel] = useState(true)
  const [onlineUserIds, setOnlineUserIds] = useState(new Set())
  const [typingUsers, setTypingUsers] = useState({})
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [replyTo, setReplyTo] = useState(null)
  const [editingMsg, setEditingMsg] = useState(null)

  // Modals: 'direct' | 'create-group' | 'edit-group' | 'add-members' | null
  const [modal, setModal] = useState(null)
  const [contacts, setContacts] = useState([])

  const socketRef = useRef(null)
  const activeIdRef = useRef(null)
  const typingTimeoutRef = useRef(null)
  const messagesEndRef = useRef(null)

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  const activeConversation = useMemo(
    () => conversations.find((c) => String(c._id) === String(activeId)) || null,
    [conversations, activeId],
  )

  // Sync total unread count to parent sidebar
  useEffect(() => {
    const total = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0)
    onUnreadChange?.(total)
  }, [conversations, onUnreadChange])

  const loadConversations = useCallback(async () => {
    try {
      const { data } = await apiGet('/chat/conversations')
      setConversations(data.data.conversations || [])
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setLoadingConvs(false)
    }
  }, [])

  const loadMessages = useCallback(async (conversationId, search = '') => {
    if (!conversationId) return
    setLoadingMsgs(true)
    try {
      const params = { page: 1, limit: 80 }
      if (search.trim()) params.search = search.trim()
      const { data } = await api.get(`/chat/conversations/${conversationId}/messages`, { params })
      setMessages(data.data.messages || [])
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setLoadingMsgs(false)
    }
  }, [])

  const markRead = useCallback((conversationId) => {
    if (!conversationId) return
    setConversations((prev) =>
      prev.map((c) => (String(c._id) === String(conversationId) ? { ...c, unreadCount: 0 } : c)),
    )
    if (socketRef.current?.connected) {
      socketRef.current.emit('chat:read', conversationId)
    } else {
      api.post(`/chat/conversations/${conversationId}/read`).catch(() => {})
    }
  }, [])

  // Initial load
  useEffect(() => {
    let active = true
    apiGet('/chat/conversations')
      .then(({ data }) => {
        if (active) setConversations(data.data.conversations || [])
      })
      .catch((err) => {
        if (active) toast.error(getApiError(err))
      })
      .finally(() => {
        if (active) setLoadingConvs(false)
      })
    return () => { active = false }
  }, [])

  // Socket.IO connection
  useEffect(() => {
    const token = localStorage.getItem('rwm_token')
    const apiUrl = import.meta.env.VITE_API_URL || ''
    const socketUrl = apiUrl.startsWith('http') ? new URL(apiUrl).origin : undefined
    const socket = io(socketUrl, {
      auth: token ? { token } : undefined,
      withCredentials: true,
    })
    socketRef.current = socket

    socket.on('chat:online_users', ({ userIds }) => {
      setOnlineUserIds(new Set((userIds || []).map(String)))
    })
    socket.on('chat:error', ({ message }) => {
      if (message) toast.error(message)
    })

    socket.on('chat:presence', ({ userId, isOnline }) => {
      setOnlineUserIds((prev) => {
        const next = new Set(prev)
        if (isOnline) next.add(String(userId))
        else next.delete(String(userId))
        return next
      })
    })

    socket.on('chat:message', ({ message }) => {
      const convId = String(message.conversation)
      const isCurrent = String(activeIdRef.current) === convId
      const isFromOther = String(message.sender?._id || message.sender) !== currentUserId

      if (isCurrent) {
        setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]))
        if (isFromOther) {
          socket.emit('chat:read', convId)
        }
      }

      setConversations((prev) => {
        const exists = prev.some((c) => String(c._id) === convId)
        if (!exists) {
          loadConversations()
          return prev
        }
        const updated = prev.map((c) => {
          if (String(c._id) !== convId) return c
          return {
            ...c,
            lastMessage: message,
            updatedAt: message.createdAt,
            unreadCount: !isCurrent && isFromOther ? (c.unreadCount || 0) + 1 : isCurrent ? 0 : c.unreadCount || 0,
          }
        })
        return [...updated].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      })
    })

    socket.on('chat:message_updated', ({ message }) => {
      if (String(activeIdRef.current) === String(message.conversation)) {
        setMessages((prev) => prev.map((m) => (m._id === message._id ? message : m)))
      }
      setConversations((prev) =>
        prev.map((c) => (c.lastMessage?._id === message._id ? { ...c, lastMessage: message } : c)),
      )
    })

    socket.on('chat:message_deleted', ({ message }) => {
      if (String(activeIdRef.current) === String(message.conversation)) {
        setMessages((prev) => prev.map((m) => (m._id === message._id ? message : m)))
      }
      setConversations((prev) =>
        prev.map((c) => (c.lastMessage?._id === message._id ? { ...c, lastMessage: message } : c)),
      )
    })

    socket.on('chat:read', ({ conversationId, userId, readAt }) => {
      if (String(activeIdRef.current) === String(conversationId)) {
        setMessages((prev) =>
          prev.map((m) => {
            const already = (m.readBy || []).some((r) => String(r.user) === String(userId))
            if (already) return m
            return { ...m, readBy: [...(m.readBy || []), { user: userId, readAt }] }
          }),
        )
      }
    })

    socket.on('chat:typing', ({ conversationId, user }) => {
      if (String(user?._id) === currentUserId) return
      setTypingUsers((prev) => ({
        ...prev,
        [conversationId]: { ...(prev[conversationId] || {}), [user._id]: getFullName(user) },
      }))
    })

    socket.on('chat:stop_typing', ({ conversationId, userId }) => {
      setTypingUsers((prev) => {
        const convTyping = { ...(prev[conversationId] || {}) }
        delete convTyping[userId]
        return { ...prev, [conversationId]: convTyping }
      })
    })

    socket.on('chat:group_created', ({ conversation }) => {
      setConversations((prev) => {
        if (prev.some((c) => String(c._id) === String(conversation._id))) return prev
        return [conversation, ...prev]
      })
    })

    socket.on('chat:group_updated', ({ conversation }) => {
      setConversations((prev) =>
        prev.map((c) => (String(c._id) === String(conversation._id) ? { ...c, ...conversation } : c)),
      )
    })

    socket.on('chat:removed_from_group', ({ conversationId }) => {
      setConversations((prev) => prev.filter((c) => String(c._id) !== String(conversationId)))
      if (String(activeIdRef.current) === String(conversationId)) {
        setActiveId(null)
        setMessages([])
        toast.info('You were removed from the group')
      }
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, [currentUserId, loadConversations])

  const selectConversation = useCallback((id) => {
    setMsgSearch('')
    setMsgSearchOpen(false)
    setReplyTo(null)
    setEditingMsg(null)
    setDraft('')
    setActiveId(id)
  }, [])

  useEffect(() => {
    if (location.state?.conversation) {
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location.pathname, location.state, navigate])

  // Load messages + mark read when active conversation changes
  useEffect(() => {
    if (!activeId) return
    let active = true
    socketRef.current?.emit('chat:join', activeId)
    api.get(`/chat/conversations/${activeId}/messages`, { params: { page: 1, limit: 80 } })
      .then(({ data }) => {
        if (active) setMessages(data.data.messages || [])
      })
      .catch((err) => {
        if (active) toast.error(getApiError(err))
      })
      .finally(() => {
        if (active) setLoadingMsgs(false)
      })
    markRead(activeId)
    return () => { active = false }
  }, [activeId, markRead])

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSearchMessages = (e) => {
    e.preventDefault()
    if (activeId) loadMessages(activeId, msgSearch)
  }

  const handleDraftChange = (value) => {
    setDraft(value)
    if (!activeId || !socketRef.current?.connected || editingMsg) return
    socketRef.current.emit('chat:typing', activeId)
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
    typingTimeoutRef.current = setTimeout(() => {
      socketRef.current?.emit('chat:stop_typing', activeId)
    }, 1500)
  }

  const handleSend = async (e) => {
    e.preventDefault()
    const content = draft.trim()
    if (!content || !activeId || sending) return

    setSending(true)
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
    socketRef.current?.emit('chat:stop_typing', activeId)

    try {
      if (editingMsg) {
        await api.patch(`/chat/messages/${editingMsg._id}`, { content })
        setEditingMsg(null)
        setDraft('')
      } else if (socketRef.current?.connected) {
        await new Promise((resolve, reject) => {
          socketRef.current.emit(
            'chat:send',
            { conversationId: activeId, content, replyTo: replyTo?._id },
            (ack) => (ack?.ok ? resolve(ack) : reject(new Error(ack?.message || 'Failed to send'))),
          )
        })
        setDraft('')
        setReplyTo(null)
      } else {
        await api.post(`/chat/conversations/${activeId}/messages`, {
          content,
          replyTo: replyTo?._id,
        })
        setDraft('')
        setReplyTo(null)
      }
    } catch (err) {
      toast.error(err.response ? getApiError(err) : err.message)
    } finally {
      setSending(false)
    }
  }

  const handleDeleteMessage = async (msg) => {
    if (!window.confirm('Delete this message?')) return
    try {
      await api.delete(`/chat/messages/${msg._id}`)
    } catch (err) {
      toast.error(getApiError(err))
    }
  }

  const openModalWithContacts = async (type) => {
    setModal(type)
    try {
      const { data } = await apiGet('/chat/users')
      setContacts(data.data.users || [])
    } catch (err) {
      toast.error(getApiError(err))
    }
  }

  const startDirectChat = async (recipientId) => {
    try {
      const { data } = await api.post('/chat/conversations/direct', { recipientId })
      const conv = data.data.conversation
      setConversations((prev) => {
        if (prev.some((c) => String(c._id) === String(conv._id))) return prev
        return [conv, ...prev]
      })
      selectConversation(conv._id)
      setModal(null)
    } catch (err) {
      toast.error(getApiError(err))
    }
  }

  const handleLeaveGroup = async () => {
    if (!activeConversation || !window.confirm('Leave this group?')) return
    try {
      await api.post(`/chat/conversations/${activeConversation._id}/leave`)
      setConversations((prev) => prev.filter((c) => String(c._id) !== String(activeConversation._id)))
      setActiveId(null)
      setMessages([])
      toast.success('You left the group')
    } catch (err) {
      toast.error(getApiError(err))
    }
  }

  const handleRemoveMember = async (memberId) => {
    if (!activeConversation || !window.confirm('Remove this member from the group?')) return
    try {
      const { data } = await api.delete(`/chat/conversations/${activeConversation._id}/members/${memberId}`)
      const updated = data.data.conversation
      setConversations((prev) =>
        prev.map((c) => (String(c._id) === String(updated._id) ? { ...c, ...updated } : c)),
      )
      toast.success('Member removed')
    } catch (err) {
      toast.error(getApiError(err))
    }
  }

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter((c) => getConversationTitle(c, currentUserId).toLowerCase().includes(q))
  }, [conversations, convSearch, currentUserId])

  const directConvs = filteredConversations.filter((c) => c.type === 'direct')
  const groupConvs = filteredConversations.filter((c) => c.type === 'group')

  const activeOther = getOtherDirectMember(activeConversation, currentUserId)
  const isActiveOtherOnline = activeOther ? onlineUserIds.has(String(activeOther._id)) : false
  const isGroupAdmin = Boolean(
    activeConversation?.type === 'group' &&
      (activeConversation.admins || []).some((a) => String(a._id || a) === currentUserId),
  )

  const typingNames = Object.values(typingUsers[activeId] || {})

  return (
    <div className="page chat-page">
      <div className={`chat-layout ${activeId ? 'chat-has-active' : ''}`}>
        {/* ---- LEFT PANEL: CONVERSATIONS ---- */}
        <aside className="chat-list-panel">
          <div className="chat-list-header">
            <h2>Messages</h2>
            <div className="chat-list-actions">
              <button
                className="icon-button"
                title="New Direct Message"
                onClick={() => openModalWithContacts('direct')}
              >
                <MessageSquarePlus size={18} />
              </button>
              <button
                className="icon-button"
                title="New Group"
                onClick={() => openModalWithContacts('create-group')}
              >
                <Users size={18} />
              </button>
            </div>
          </div>

          <div className="chat-search-box">
            <Search size={14} />
            <input
              placeholder="Search conversations…"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
            />
          </div>

          <div className="chat-conv-scroll">
            {loadingConvs ? (
              <div className="chat-empty-mini">Loading conversations…</div>
            ) : !filteredConversations.length ? (
              <div className="chat-empty-mini">
                No conversations yet. Start a direct chat or create a group.
              </div>
            ) : (
              <>
                {directConvs.length > 0 && (
                  <div className="chat-group-label">Direct Messages</div>
                )}
                {directConvs.map((conv) => {
                  const other = getOtherDirectMember(conv, currentUserId)
                  const online = other && onlineUserIds.has(String(other._id))
                  return (
                    <ConversationItem
                      key={conv._id}
                      conv={conv}
                      title={getConversationTitle(conv, currentUserId)}
                      initials={getInitials(other)}
                      online={online}
                      active={String(conv._id) === String(activeId)}
                      onClick={() => selectConversation(conv._id)}
                    />
                  )
                })}

                {groupConvs.length > 0 && (
                  <div className="chat-group-label">Groups</div>
                )}
                {groupConvs.map((conv) => (
                  <ConversationItem
                    key={conv._id}
                    conv={conv}
                    title={conv.name || 'Group'}
                    isGroup
                    active={String(conv._id) === String(activeId)}
                    onClick={() => selectConversation(conv._id)}
                  />
                ))}
              </>
            )}
          </div>
        </aside>

        {/* ---- MAIN CHAT PANEL ---- */}
        <section className="chat-main-panel">
          {!activeConversation ? (
            <div className="chat-placeholder">
              <div className="empty-icon"><MessageSquarePlus size={22} /></div>
              <h3>Select a conversation</h3>
              <p>Choose an existing thread on the left or start a new direct message or department group.</p>
            </div>
          ) : (
            <>
              <header className="chat-main-header">
                <button
                  className="icon-button chat-back-btn"
                  aria-label="Back to conversations"
                  onClick={() => setActiveId(null)}
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="chat-header-avatar">
                  <div className={`avatar ${activeConversation.type === 'group' ? 'avatar-group' : ''}`}>
                    {activeConversation.type === 'group'
                      ? <Users size={16} />
                      : getInitials(activeOther)}
                  </div>
                  {activeConversation.type === 'direct' && (
                    <span className={`online-dot ${isActiveOtherOnline ? 'online' : ''}`} />
                  )}
                </div>
                <div className="chat-header-info">
                  <b>{getConversationTitle(activeConversation, currentUserId)}</b>
                  <small>
                    {activeConversation.type === 'direct'
                      ? (isActiveOtherOnline ? 'Online' : roleLabels[activeOther?.role] || 'Offline')
                      : `${activeConversation.members?.length || 0} members${activeConversation.department?.name ? ` · ${activeConversation.department.name}` : activeConversation.isCrossDepartment ? ' · Cross-department' : ''}`}
                  </small>
                </div>
                <div className="chat-header-actions">
                  <button
                    className={`icon-button ${msgSearchOpen ? 'icon-button-on' : ''}`}
                    title="Search messages"
                    onClick={() => {
                      const next = !msgSearchOpen
                      setMsgSearchOpen(next)
                      if (!next && msgSearch) {
                        setMsgSearch('')
                        loadMessages(activeId, '')
                      }
                    }}
                  >
                    <Search size={17} />
                  </button>
                  {activeConversation.type === 'group' && (
                    <button
                      className={`icon-button ${showInfoPanel ? 'icon-button-on' : ''}`}
                      title="Group details"
                      onClick={() => setShowInfoPanel((v) => !v)}
                    >
                      <Info size={17} />
                    </button>
                  )}
                </div>
              </header>

              {msgSearchOpen && (
                <form className="chat-msg-search" onSubmit={handleSearchMessages}>
                  <Search size={14} />
                  <input
                    placeholder="Search in this conversation…"
                    value={msgSearch}
                    onChange={(e) => setMsgSearch(e.target.value)}
                  />
                  <button type="submit" className="button button-secondary">Search</button>
                </form>
              )}

              <div className="chat-messages">
                {loadingMsgs ? (
                  <div className="chat-empty-mini">Loading messages…</div>
                ) : !messages.length ? (
                  <div className="chat-empty-mini">No messages yet. Say hello!</div>
                ) : (
                  messages.map((msg) => {
                    const isMine = String(msg.sender?._id || msg.sender) === currentUserId
                    const isDeleted = Boolean(msg.deletedAt)
                    const readByOthers = (msg.readBy || []).some((r) => String(r.user) !== currentUserId)
                    return (
                      <div key={msg._id} className={`chat-msg-row ${isMine ? 'mine' : ''}`}>
                        <div className={`chat-bubble ${isMine ? 'mine' : ''} ${isDeleted ? 'deleted' : ''}`}>
                          {activeConversation.type === 'group' && !isMine && (
                            <div className="chat-sender-name">{getFullName(msg.sender)}</div>
                          )}

                          {msg.replyTo && (
                            <div className="chat-reply-quote">
                              <b>{getFullName(msg.replyTo.sender)}</b>
                              <span>{msg.replyTo.deletedAt ? 'Deleted message' : msg.replyTo.content}</span>
                            </div>
                          )}

                          <div className="chat-msg-text">
                            {isDeleted ? <em>This message was deleted</em> : msg.content}
                          </div>

                          <div className="chat-msg-meta">
                            <span>{formatTime(msg.createdAt)}</span>
                            {msg.editedAt && !isDeleted && <span>· edited</span>}
                            {isMine && !isDeleted && (
                              <span className="chat-receipt" title={readByOthers ? 'Read' : 'Sent'}>
                                {readByOthers ? <CheckCheck size={13} /> : <Check size={13} />}
                              </span>
                            )}
                          </div>

                          {!isDeleted && (
                            <div className="chat-msg-actions">
                              <button
                                type="button"
                                title="Reply"
                                onClick={() => { setEditingMsg(null); setReplyTo(msg) }}
                              >
                                <Reply size={13} />
                              </button>
                              {isMine && (
                                <>
                                  <button
                                    type="button"
                                    title="Edit"
                                    onClick={() => { setReplyTo(null); setEditingMsg(msg); setDraft(msg.content) }}
                                  >
                                    <Pencil size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete"
                                    onClick={() => handleDeleteMessage(msg)}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {typingNames.length > 0 && (
                <div className="chat-typing-bar">
                  {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…
                </div>
              )}

              {(replyTo || editingMsg) && (
                <div className="chat-composer-banner">
                  <div>
                    <b>{editingMsg ? 'Editing message' : `Replying to ${getFullName(replyTo.sender)}`}</b>
                    <small>{editingMsg ? editingMsg.content : replyTo.content}</small>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => { setReplyTo(null); setEditingMsg(null); if (editingMsg) setDraft('') }}
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <form className="chat-composer" onSubmit={handleSend}>
                <input
                  placeholder={editingMsg ? 'Edit your message…' : 'Write a message…'}
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                />
                <button className="button button-primary" type="submit" disabled={sending || !draft.trim()}>
                  <Send size={15} />
                  {editingMsg ? 'Save' : 'Send'}
                </button>
              </form>
            </>
          )}
        </section>

        {/* ---- RIGHT PANEL: GROUP INFO ---- */}
        {activeConversation?.type === 'group' && showInfoPanel && (
          <aside className="chat-info-panel">
            <div className="chat-info-header">
              <h3>Group Info</h3>
              <button className="icon-button" onClick={() => setShowInfoPanel(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="chat-info-body">
              <div className="chat-info-title">
                <b>{activeConversation.name}</b>
                <p>{activeConversation.description || 'No description provided.'}</p>
                <span className="quiet-tag">
                  {activeConversation.department?.name || (activeConversation.isCrossDepartment ? 'Cross-Department' : 'Department Group')}
                </span>
              </div>

              {isGroupAdmin && (
                <div className="chat-info-admin-btns">
                  <button className="button button-secondary" onClick={() => setModal('edit-group')}>
                    <Pencil size={14} /> Edit Group
                  </button>
                  <button className="button button-secondary" onClick={() => openModalWithContacts('add-members')}>
                    <UserPlus size={14} /> Add Member
                  </button>
                </div>
              )}

              <div className="chat-members-heading">
                Members ({activeConversation.members?.length || 0})
              </div>
              <div className="chat-members-list">
                {(activeConversation.members || []).map((member) => {
                  const memberId = String(member._id)
                  const isAdmin = (activeConversation.admins || []).some((a) => String(a._id || a) === memberId)
                  const online = onlineUserIds.has(memberId)
                  return (
                    <div className="chat-member-row" key={memberId}>
                      <div className="chat-header-avatar">
                        <div className="avatar avatar-table">{getInitials(member)}</div>
                        <span className={`online-dot ${online ? 'online' : ''}`} />
                      </div>
                      <div className="chat-member-copy">
                        <b>
                          {getFullName(member)}
                          {memberId === currentUserId && ' (You)'}
                        </b>
                        <small>{roleLabels[member.role] || member.role}</small>
                      </div>
                      {isAdmin && (
                        <span className="chat-admin-badge" title="Group Admin">
                          <Shield size={11} /> Admin
                        </span>
                      )}
                      {isGroupAdmin && memberId !== currentUserId && (
                        <button
                          className="icon-button"
                          title="Remove member"
                          onClick={() => handleRemoveMember(memberId)}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>

              <button className="button button-secondary chat-leave-btn" onClick={handleLeaveGroup}>
                <LogOut size={14} /> Leave Group
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* ---- MODALS ---- */}
      {modal === 'direct' && (
        <DirectChatModal
          contacts={contacts}
          onlineUserIds={onlineUserIds}
          onClose={() => setModal(null)}
          onSelect={startDirectChat}
        />
      )}

      {modal === 'create-group' && (
        <CreateGroupModal
          contacts={contacts}
          isManager={currentUser?.role === 'department_manager'}
          onClose={() => setModal(null)}
          onCreated={(conv) => {
            setConversations((prev) => [conv, ...prev])
            selectConversation(conv._id)
            setModal(null)
          }}
        />
      )}

      {modal === 'edit-group' && activeConversation && (
        <EditGroupModal
          conversation={activeConversation}
          onClose={() => setModal(null)}
          onUpdated={(updated) => {
            setConversations((prev) =>
              prev.map((c) => (String(c._id) === String(updated._id) ? { ...c, ...updated } : c)),
            )
            setModal(null)
          }}
        />
      )}

      {modal === 'add-members' && activeConversation && (
        <AddMembersModal
          conversation={activeConversation}
          contacts={contacts}
          onClose={() => setModal(null)}
          onAdded={(updated) => {
            setConversations((prev) =>
              prev.map((c) => (String(c._id) === String(updated._id) ? { ...c, ...updated } : c)),
            )
            setModal(null)
          }}
        />
      )}
    </div>
  )
}

function ConversationItem({ conv, title, initials, online, isGroup, active, onClick }) {
  const lastText = conv.lastMessage
    ? conv.lastMessage.deletedAt
      ? 'Message deleted'
      : conv.lastMessage.content
    : 'No messages yet'

  return (
    <button className={`chat-conv-item ${active ? 'active' : ''}`} onClick={onClick}>
      <div className="chat-header-avatar">
        <div className={`avatar ${isGroup ? 'avatar-group' : ''}`}>
          {isGroup ? <Users size={15} /> : initials}
        </div>
        {!isGroup && <span className={`online-dot ${online ? 'online' : ''}`} />}
      </div>
      <div className="chat-conv-copy">
        <div className="chat-conv-top">
          <b>{title}</b>
          <small>{formatShortDate(conv.lastMessage?.createdAt || conv.updatedAt)}</small>
        </div>
        <div className="chat-conv-bottom">
          <span>{lastText}</span>
          {conv.unreadCount > 0 && <em className="chat-unread-pill">{conv.unreadCount}</em>}
        </div>
      </div>
    </button>
  )
}

function DirectChatModal({ contacts, onlineUserIds, onClose, onSelect }) {
  const [search, setSearch] = useState('')
  const filtered = contacts.filter((u) =>
    `${getFullName(u)} ${u.email} ${u.role}`.toLowerCase().includes(search.toLowerCase()),
  )
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">NEW CONVERSATION</p>
            <h2>Start Direct Message</h2>
          </div>
          <button className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="chat-search-box" style={{ margin: '0 0 14px' }}>
          <Search size={14} />
          <input placeholder="Search colleagues…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="chat-modal-list">
          {filtered.length ? filtered.map((u) => (
            <button key={u._id} className="chat-modal-user" onClick={() => onSelect(u._id)}>
              <div className="chat-header-avatar">
                <div className="avatar avatar-table">{getInitials(u)}</div>
                <span className={`online-dot ${onlineUserIds.has(String(u._id)) ? 'online' : ''}`} />
              </div>
              <div className="chat-member-copy">
                <b>{getFullName(u)}</b>
                <small>{roleLabels[u.role] || u.role} · {u.email}</small>
              </div>
            </button>
          )) : <div className="chat-empty-mini">No eligible contacts found.</div>}
        </div>
      </section>
    </div>
  )
}

function CreateGroupModal({ contacts, isManager, onClose, onCreated }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selected, setSelected] = useState([])
  const [managerOnly, setManagerOnly] = useState(false)
  const [saving, setSaving] = useState(false)
  const eligibleContacts = managerOnly
    ? contacts.filter((contact) => contact.role === 'department_manager')
    : contacts

  const toggle = (id) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const submit = async (e) => {
    e.preventDefault()
    if (!name.trim()) return toast.error('Group name is required')
    setSaving(true)
    try {
      const { data } = await api.post('/chat/conversations/group', {
        name: name.trim(),
        description: description.trim(),
        memberIds: selected,
        managerOnly,
      })
      toast.success('Group created')
      onCreated(data.data.conversation)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">NEW GROUP</p>
            <h2>Create Group Chat</h2>
          </div>
          <button className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>
        <form className="form-stack" onSubmit={submit}>
          <label className="form-field">
            <span>Group name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Engineering Sync" required />
          </label>
          <label className="form-field">
            <span>Description (optional)</span>
            <textarea rows="2" value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          {isManager && (
            <label className="chat-modal-check">
              <input
                type="checkbox"
                checked={managerOnly}
                onChange={(event) => {
                  setManagerOnly(event.target.checked)
                  setSelected([])
                }}
              />
              <span>Manager-only group <small>(only active Department Managers can join)</small></span>
            </label>
          )}
          <div className="form-field">
            <span>Add members ({selected.length} selected)</span>
            <div className="chat-modal-list">
              {eligibleContacts.map((u) => (
                <label key={u._id} className="chat-modal-check">
                  <input
                    type="checkbox"
                    checked={selected.includes(u._id)}
                    onChange={() => toggle(u._id)}
                  />
                  <span>{getFullName(u)} <small>({roleLabels[u.role] || u.role})</small></span>
                </label>
              ))}
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Creating…' : 'Create Group'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function EditGroupModal({ conversation, onClose, onUpdated }) {
  const [name, setName] = useState(conversation.name || '')
  const [description, setDescription] = useState(conversation.description || '')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!name.trim()) return toast.error('Group name is required')
    setSaving(true)
    try {
      const { data } = await api.patch(`/chat/conversations/${conversation._id}`, {
        name: name.trim(),
        description: description.trim(),
      })
      toast.success('Group updated')
      onUpdated(data.data.conversation)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">GROUP SETTINGS</p>
            <h2>Edit Group</h2>
          </div>
          <button className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>
        <form className="form-stack" onSubmit={submit}>
          <label className="form-field">
            <span>Group name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label className="form-field">
            <span>Description</span>
            <textarea rows="3" value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function AddMembersModal({ conversation, contacts, onClose, onAdded }) {
  const existingIds = new Set((conversation.members || []).map((m) => String(m._id)))
  const available = contacts.filter((u) => !existingIds.has(String(u._id)))
  const [selected, setSelected] = useState([])
  const [saving, setSaving] = useState(false)

  const toggle = (id) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const submit = async (e) => {
    e.preventDefault()
    if (!selected.length) return toast.error('Select at least one member')
    setSaving(true)
    try {
      const { data } = await api.post(`/chat/conversations/${conversation._id}/members`, {
        memberIds: selected,
      })
      toast.success('Members added')
      onAdded(data.data.conversation)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">GROUP MEMBERS</p>
            <h2>Add Members</h2>
          </div>
          <button className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>
        <form className="form-stack" onSubmit={submit}>
          <div className="chat-modal-list">
            {available.length ? available.map((u) => (
              <label key={u._id} className="chat-modal-check">
                <input
                  type="checkbox"
                  checked={selected.includes(u._id)}
                  onChange={() => toggle(u._id)}
                />
                <span>{getFullName(u)} <small>({roleLabels[u.role] || u.role})</small></span>
              </label>
            )) : <div className="chat-empty-mini">All eligible contacts are already in this group.</div>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={saving || !selected.length}>
              {saving ? 'Adding…' : 'Add Selected'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
