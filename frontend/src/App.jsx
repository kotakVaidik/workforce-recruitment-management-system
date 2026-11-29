import {
  createContext, lazy, Suspense, useContext, useEffect,
  useMemo, useRef, useState,
} from 'react'
import {
  BrowserRouter, Navigate, NavLink, Route, Routes,
  useLocation, useNavigate, useParams,
} from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { Toaster, toast } from 'sonner'
import {
  ArrowDownToLine, ArrowRight, Bell, BriefcaseBusiness, CalendarDays,
  ChevronDown, CircleHelp, Clock3, LayoutDashboard, LogOut, Menu,
  MessageSquare, Plus, Search, Settings2, ShieldCheck, Users, X, User,
  FileText, ClipboardCheck, BarChart3, UserCog, ScrollText,
} from 'lucide-react'
import api, { apiGet, getApiError } from './api'
import ChatPage from './ChatPage'
import TaskPage from './TaskPage'
import MeetingPage from './MeetingPage'
import ManagerDirectoryPage from './ManagerDirectoryPage'
import './App.css'

const ApplicationChart = lazy(() =>
  import('./DashboardCharts').then((m) => ({ default: m.ApplicationChart }))
)
const AttendanceChart = lazy(() =>
  import('./DashboardCharts').then((m) => ({ default: m.AttendanceChart }))
)

const AuthContext = createContext(null)
const useAuth = () => useContext(AuthContext)
const APP_STARTED_AT = new Date()

const roleLabels = {
  super_admin: 'Super Admin',
  hr_manager: 'HR Manager',
  recruiter: 'Recruiter',
  department_manager: 'Department Manager',
  employee: 'Employee',
  candidate: 'Candidate',
}

const normalizeRole = (role) => {
  const value = String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  const aliases = {
    superadmin: 'super_admin',
    hrmanager: 'hr_manager',
    departmentmanager: 'department_manager',
  }
  return aliases[value] || ([
    'super_admin',
    'hr_manager',
    'recruiter',
    'department_manager',
    'employee',
    'candidate',
  ].includes(value) ? value : '')
}

function getCachedUser() {
  try {
    const cachedUser = JSON.parse(localStorage.getItem('rwm_user') || 'null')
    const role = normalizeRole(cachedUser?.role)
    if (!cachedUser || typeof cachedUser !== 'object' || !role) {
      localStorage.removeItem('rwm_user')
      return null
    }
    return { ...cachedUser, role }
  } catch {
    localStorage.removeItem('rwm_user')
    return null
  }
}

const moduleForRole = (role) => {
  const canonicalRole = normalizeRole(role)
  if (canonicalRole === 'super_admin') return '/admin'
  if (canonicalRole === 'hr_manager' || canonicalRole === 'recruiter') return '/hr'
  if (canonicalRole === 'department_manager') return '/manager'
  if (canonicalRole === 'employee') return '/app/dashboard'
  return '/app/jobs'
}

const moduleRoles = {
  admin: ['super_admin'],
  hr: ['hr_manager', 'recruiter'],
  manager: ['department_manager'],
  employee: ['employee'],
}

const navigation = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview', roles: ['super_admin', 'hr_manager', 'recruiter', 'department_manager', 'employee'] },
  { id: 'hr-management', label: 'HR Management', icon: ClipboardCheck, group: 'People', roles: ['hr_manager'] },
  { id: 'employees', label: 'Employee Management', icon: Users, group: 'People', roles: ['super_admin', 'hr_manager', 'department_manager'] },
  { id: 'departments', label: 'Departments', icon: BriefcaseBusiness, group: 'People', roles: ['super_admin', 'hr_manager', 'department_manager'] },
  { id: 'attendance', label: 'Attendance', icon: Clock3, group: 'People', roles: ['super_admin', 'hr_manager', 'department_manager', 'employee'] },
  { id: 'leaves', label: 'Leave Management', icon: CalendarDays, group: 'People', roles: ['super_admin', 'hr_manager', 'department_manager', 'employee'] },
  { id: 'tasks', label: 'Task Management', icon: ClipboardCheck, group: 'People', roles: ['super_admin', 'hr_manager', 'department_manager', 'employee'] },
  { id: 'task-reviews', label: 'Task Reviews', icon: ClipboardCheck, group: 'People', roles: ['department_manager'] },
  { id: 'profile', label: 'My Profile', icon: User, group: 'Workspace', roles: ['department_manager'] },
  { id: 'candidate-profile', label: 'Personal Profile', icon: User, group: 'People', roles: ['employee', 'candidate'] },
  { id: 'onboarding', label: 'Onboarding', icon: ClipboardCheck, group: 'People', roles: ['super_admin', 'hr_manager', 'employee'] },
  { id: 'recruitment', label: 'Recruitment', icon: BriefcaseBusiness, group: 'Recruitment', roles: ['super_admin', 'hr_manager', 'recruiter'] },
  { id: 'jobs', label: 'Jobs', icon: BriefcaseBusiness, group: 'Recruitment', roles: ['super_admin', 'hr_manager', 'recruiter', 'candidate'] },
  { id: 'candidates', label: 'Candidates', icon: Users, group: 'Recruitment', roles: ['super_admin', 'hr_manager', 'recruiter'] },
  { id: 'applications', label: 'My Applications', icon: ArrowDownToLine, group: 'Recruitment', roles: ['super_admin', 'hr_manager', 'recruiter', 'candidate'] },
  { id: 'interviews', label: 'Interviews', icon: CalendarDays, group: 'Recruitment', roles: ['super_admin', 'hr_manager', 'recruiter', 'candidate'] },
  { id: 'meetings', label: 'Meetings', icon: CalendarDays, group: 'Workspace', roles: ['super_admin', 'hr_manager', 'department_manager', 'employee'] },
  { id: 'documents', label: 'My Documents', icon: FileText, group: 'Workspace', roles: ['super_admin', 'hr_manager', 'employee', 'candidate'] },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3, group: 'Workspace', roles: ['super_admin', 'hr_manager', 'recruiter', 'department_manager'] },
  { id: 'chat', label: 'Messages', icon: MessageSquare, group: 'Workspace', roles: ['super_admin', 'hr_manager', 'recruiter', 'department_manager', 'employee'] },
  { id: 'manager-directory', label: 'Manager Directory', icon: Users, group: 'Workspace', roles: ['department_manager'] },
  { id: 'notifications', label: 'Notifications', icon: Bell, group: 'Workspace', roles: ['super_admin', 'hr_manager', 'recruiter', 'department_manager', 'employee', 'candidate'] },
  { id: 'users', label: 'Account Invitations', icon: UserCog, group: 'Administration', roles: ['super_admin', 'hr_manager'] },
  { id: 'audit-logs', label: 'Audit Logs', icon: ScrollText, group: 'Administration', roles: ['super_admin'] },
  { id: 'settings', label: 'Settings', icon: Settings2, group: 'Workspace', roles: ['super_admin', 'hr_manager', 'recruiter', 'department_manager', 'employee', 'candidate'] },
]

const managerNavigation = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'departments', label: 'My Department', icon: BriefcaseBusiness, group: 'People' },
  { id: 'employees', label: 'Employee Directory', icon: Users, group: 'People' },
  { id: 'tasks', label: 'Team Tasks', icon: ClipboardCheck, group: 'People' },
  { id: 'task-reviews', label: 'Task Reviews', icon: ClipboardCheck, group: 'People' },
  { id: 'attendance', label: 'Team Attendance', icon: Clock3, group: 'People' },
  { id: 'leaves', label: 'Leave Requests', icon: CalendarDays, group: 'People' },
  { id: 'meetings', label: 'Department Meetings', icon: CalendarDays, group: 'Workspace' },
  { id: 'chat', label: 'Department Chat', icon: MessageSquare, group: 'Workspace' },
  { id: 'manager-directory', label: 'Manager Directory', icon: Users, group: 'Workspace' },
  { id: 'notifications', label: 'Notifications', icon: Bell, group: 'Workspace' },
  { id: 'profile', label: 'My Profile', icon: User, group: 'Workspace' },
  { id: 'settings', label: 'Settings', icon: Settings2, group: 'Workspace' },
]

const sectionInfo = {
  jobs: { title: 'Jobs', subtitle: 'Manage open roles and review opportunities.', endpoint: '/jobs', key: 'jobs' },
  candidates: { title: 'Candidates', subtitle: 'Review candidate profiles and experience.', endpoint: '/candidates', key: 'candidates' },
  applications: { title: 'Applications', subtitle: 'Track candidate progress through your hiring pipeline.', endpoint: '/applications', key: 'applications' },
  interviews: { title: 'Interviews', subtitle: 'Coordinate upcoming interviews and feedback.', endpoint: '/interviews', key: 'interviews' },
  departments: { title: 'Departments', subtitle: 'Organize teams and department ownership.', endpoint: '/departments', key: 'departments' },
  employees: { title: 'Employees', subtitle: 'View your organization\'s employee directory.', endpoint: '/employees', key: 'employees' },
  attendance: { title: 'Attendance', subtitle: 'Review attendance records and working hours.', endpoint: '/attendance', key: 'records' },
  leaves: { title: 'Leave Management', subtitle: 'Submit and review employee leave requests.', endpoint: '/leaves', key: 'leaves' },
  notifications: { title: 'Notifications', subtitle: 'Stay up to date with activity in your account.', endpoint: '/notifications', key: 'notifications' },
  'candidate-profile': { title: 'My Profile', subtitle: 'Manage your candidate profile.', endpoint: '/candidates/me', key: 'candidate' },
  'manager-directory': { title: 'Manager Directory', subtitle: 'Find Department Managers across the company.', endpoint: '/chat/managers', key: 'managers' },
}

function initials(user) {
  return `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`.toUpperCase() || 'U'
}
function displayName(user) {
  return [user?.firstName, user?.lastName].filter(Boolean).join(' ') || user?.email || 'User'
}
function dateLabel(value, includeTime = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en', includeTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}
function relationName(value, fields = ['firstName', 'lastName']) {
  if (!value) return '—'
  if (typeof value !== 'object') return String(value)
  return fields.map((f) => value[f]).filter(Boolean).join(' ') || value.name || value.title || value.email || '—'
}

/* ============================================================
   APP ROOT
   ============================================================ */
function App() {
  const [user, setUser] = useState(getCachedUser)
  const [checkingAuth, setCheckingAuth] = useState(
    () => Boolean(localStorage.getItem('rwm_token')) && !getCachedUser()
  )

  useEffect(() => {
    if (!localStorage.getItem('rwm_token')) return
    apiGet('/auth/me')
      .then(({ data }) => {
        const authenticatedUser = data.data.user
        setUser({ ...authenticatedUser, role: normalizeRole(authenticatedUser.role) })
      })
      .catch((error) => {
        if ([401, 403].includes(error.response?.status)) {
          localStorage.removeItem('rwm_token')
          localStorage.removeItem('rwm_user')
          setUser(null)
        }
      })
      .finally(() => setCheckingAuth(false))
  }, [])

  const authValue = useMemo(() => ({
    user,
    setUser: (nextUser, token) => {
      const normalizedUser = nextUser
        ? { ...nextUser, role: normalizeRole(nextUser.role) }
        : null
      if (token) localStorage.setItem('rwm_token', token)
      if (normalizedUser) localStorage.setItem('rwm_user', JSON.stringify(normalizedUser))
      setUser(normalizedUser)
    },
    logout: async () => {
      try { await api.post('/auth/logout') } catch { /* still clear locally */ }
      localStorage.removeItem('rwm_token')
      localStorage.removeItem('rwm_user')
      setUser(null)
    },
  }), [user])

  if (checkingAuth) {
    return (
      <div className="boot-screen">
        <div className="spinner" />
        <span>Loading your workspace…</span>
      </div>
    )
  }

  return (
    <AuthContext.Provider value={authValue}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<AuthLanding user={user} />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/register" element={<Navigate to="/candidate/register" replace />} />
          <Route path="/admin/login" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="admin-login" portal="admin" />} />
          <Route path="/admin/accept-invitation" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="admin-invite" portal="admin" register />} />
          <Route path="/hr/login" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="hr-login" portal="hr" />} />
          <Route path="/hr/accept-invitation" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="hr-invite" portal="hr" register />} />
          <Route path="/employee/login" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="employee-login" portal="employee" />} />
          <Route path="/employee/register" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="employee-register" portal="employee" register />} />
          <Route path="/manager/login" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="manager-login" portal="manager" />} />
          <Route path="/manager/register" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="manager-register" portal="manager" register />} />
          <Route path="/candidate/login" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="candidate-login" portal="candidate" />} />
          <Route path="/candidate/register" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="candidate-register" portal="candidate" register />} />
          <Route path="/admin/forgot-password" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="admin-forgot" portal="admin" forgot />} />
          <Route path="/hr/forgot-password" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="hr-forgot" portal="hr" forgot />} />
          <Route path="/employee/forgot-password" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="employee-forgot" portal="employee" forgot />} />
          <Route path="/manager/forgot-password" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="manager-forgot" portal="manager" forgot />} />
          <Route path="/candidate/forgot-password" element={user ? <Navigate to={moduleForRole(user.role)} replace /> : <AuthPage key="candidate-forgot" portal="candidate" forgot />} />
          <Route path="/forgot-password" element={user ? <Navigate to="/app" replace /> : <AuthPage key="forgot" forgot />} />
          <Route path="/dashboard" element={user ? <Navigate to="/app/dashboard" replace /> : <Navigate to="/login" replace />} />
          <Route path="/employees" element={user ? <Navigate to="/app/employees" replace /> : <Navigate to="/login" replace />} />
          <Route path="/recruitment" element={user ? <Navigate to="/app/applications" replace /> : <Navigate to="/login" replace />} />
          <Route path="/jobs" element={user ? <Navigate to="/app/jobs" replace /> : <Navigate to="/login" replace />} />
          <Route path="/candidates" element={user ? <Navigate to="/app/candidates" replace /> : <Navigate to="/login" replace />} />
          <Route path="/applications" element={user ? <Navigate to="/app/applications" replace /> : <Navigate to="/login" replace />} />
          <Route path="/interviews" element={user ? <Navigate to="/app/interviews" replace /> : <Navigate to="/login" replace />} />
          <Route path="/meetings" element={user ? <Navigate to="/app/meetings" replace /> : <Navigate to="/login" replace />} />
          <Route path="/attendance" element={user ? <Navigate to="/app/attendance" replace /> : <Navigate to="/login" replace />} />
          <Route path="/leave" element={user ? <Navigate to="/app/leaves" replace /> : <Navigate to="/login" replace />} />
          <Route path="/onboarding" element={user ? <Navigate to="/app/onboarding" replace /> : <Navigate to="/login" replace />} />
          <Route path="/calendar" element={user ? <Navigate to="/app/calendar" replace /> : <Navigate to="/login" replace />} />
          <Route path="/documents" element={user ? <Navigate to="/app/documents" replace /> : <Navigate to="/login" replace />} />
          <Route path="/reports" element={user ? <Navigate to="/app/reports" replace /> : <Navigate to="/login" replace />} />
          <Route path="/settings" element={user ? <Navigate to="/app/settings" replace /> : <Navigate to="/login" replace />} />
          <Route path="/admin" element={<ModuleRoute moduleName="admin" />} />
          <Route path="/admin/*" element={<ModuleRoute moduleName="admin" />} />
          <Route path="/hr" element={<ModuleRoute moduleName="hr" />} />
          <Route path="/hr/*" element={<ModuleRoute moduleName="hr" />} />
          <Route path="/manager" element={<ModuleRoute moduleName="manager" />} />
          <Route path="/manager/*" element={<ModuleRoute moduleName="manager" />} />
          <Route path="/employee" element={<ModuleRoute moduleName="employee" />} />
          <Route path="/employee/*" element={<ModuleRoute moduleName="employee" />} />
          <Route path="/app/*"    element={user ? <AppShell /> : <Navigate to="/login" replace />} />
          <Route path="*"         element={<Navigate to={user ? moduleForRole(user.role) : '/login'} replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="top-right" richColors />
    </AuthContext.Provider>
  )
}

/* ============================================================
   AUTH PAGE
   ============================================================ */
function AuthLanding({ user }) {
  if (user) return <Navigate to={moduleForRole(user.role)} replace />

  const portals = [
    { title: 'Admin', path: '/admin/login', note: 'System administration' },
    { title: 'HR', path: '/hr/login', note: 'People operations' },
    { title: 'Employee', path: '/employee/login', note: 'Employee workspace' },
    { title: 'Manager', path: '/manager/login', note: 'Team workspace' },
    { title: 'Candidate', path: '/candidate/login', note: 'Recruitment portal' },
  ]

  return (
    <main className="auth-page auth-landing">
      <section className="auth-aside">
        <div className="brand brand-light">
          <span className="brand-mark"><ShieldCheck size={21} /></span>
          <span>Northstar<span className="brand-light-sub">People operations</span></span>
        </div>
        <div className="auth-pitch">
          <div className="eyebrow">NORTHSTAR WORKSPACE</div>
          <h1>One workspace for every part of work.</h1>
          <p>Choose your secure sign-in portal to continue.</p>
        </div>
        <div className="aside-foot">Recruitment &amp; Workforce Management</div>
      </section>
      <section className="auth-content">
        <div className="portal-picker">
          <p className="eyebrow">SIGN IN</p>
          <h2>Select your workspace</h2>
          <p className="muted">Use the account provided for your Northstar role.</p>
          <div className="portal-list">
            {portals.map(({ title, path, note }) => (
              <NavLink className="portal-option" to={path} key={path}>
                <span><b>{title}</b><small>{note}</small></span>
                <ArrowRight size={17} />
              </NavLink>
            ))}
          </div>
        </div>
      </section>
    </main>
  )
}

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
})

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter your first name'),
  lastName: z.string().trim().min(1, 'Enter your last name'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
})

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
})

const invitedRegisterSchema = registerSchema.extend({
  invitationToken: z.string().min(32, 'Use the invitation link provided by your administrator'),
})

const portalTitles = {
  admin: 'Admin',
  hr: 'HR',
  employee: 'Employee',
  manager: 'Manager',
  candidate: 'Candidate',
}

function AuthPage({ portal = 'candidate', register = false, forgot = false }) {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [submitting, setSubmitting] = useState(false)
  const [challenge, setChallenge] = useState(null)
  const [resetToken, setResetToken] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const invitedRegistration = register && ['admin', 'hr', 'employee', 'manager'].includes(portal)
  const { register: bind, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(
      forgot ? forgotPasswordSchema
        : invitedRegistration ? invitedRegisterSchema
          : register ? registerSchema : loginSchema
    ),
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      invitationToken: new URLSearchParams(location.search).get('invite') || '',
    },
  })

  const submit = async (values) => {
    setSubmitting(true)
    try {
      if (forgot) {
        const { data } = await api.post('/auth/forgot-password', { email: values.email })
        if (data.data?.challengeId) setChallenge(data.data)
        toast.success(data.message)
        return
      }
      const payload = register
        ? invitedRegistration
          ? { ...values, invitationToken: values.invitationToken }
          : values
        : { email: values.email, password: values.password, portal }
      const endpoint = register
        ? invitedRegistration ? '/auth/register-invited' : '/auth/register'
        : '/auth/login'
      const { data } = await api.post(endpoint, payload)
      if (register && data.data?.challengeId) {
        setChallenge(data.data)
        toast.success('Verification code sent')
        return
      }
      setUser(data.data.user, data.token)
      toast.success(register ? 'Your account is ready' : 'Welcome back')
      navigate(moduleForRole(data.data.user.role))
    } catch (error) {
      toast.error(getApiError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-aside">
        <div className="brand brand-light">
          <span className="brand-mark"><ShieldCheck size={21} /></span>
          <span>Northstar<span className="brand-light-sub">People operations</span></span>
        </div>
        <div className="auth-pitch">
          <div className="eyebrow">PEOPLE FIRST. WORK BETTER.</div>
          <h1>Build a workplace where great work happens.</h1>
          <p>One connected workspace for hiring, people operations, and the teams moving your business forward.</p>
        </div>
        <div className="aside-foot">Recruitment &amp; Workforce Management</div>
      </section>
      <section className="auth-content">
        <div className={`auth-card ${register ? 'auth-card-register' : 'auth-card-login'}`}>
          <div className="auth-mobile-brand">
            <span className="brand-mark"><ShieldCheck size={19} /></span>
            Northstar
          </div>
          {challenge ? (
            resetToken ? (
              <ResetPasswordForm
                resetToken={resetToken}
                portal={portal}
                newPassword={newPassword}
                confirmPassword={confirmPassword}
                setNewPassword={setNewPassword}
                setConfirmPassword={setConfirmPassword}
              />
            ) : (
              <OtpVerification
                challenge={challenge}
                onChangeEmail={() => setChallenge(null)}
                onVerified={(result) => {
                  if (challenge.purpose === 'password_reset') {
                    setResetToken(result.resetToken)
                  } else {
                    setUser(result.data.user, result.token)
                    toast.success('Welcome to Northstar')
                    navigate(moduleForRole(result.data.user.role))
                  }
                }}
              />
            )
          ) : (
            <>
              <p className="eyebrow">NORTHSTAR WORKSPACE</p>
              <h2>{forgot ? 'Reset your password' : register ? `Create your ${portalTitles[portal]} account` : `${portalTitles[portal]} Login`}</h2>
              <p className="muted">
                {forgot
                  ? 'Enter your registered email to receive a verification code.'
                  : register && invitedRegistration
                    ? 'Complete registration using the one-time invitation link from your administrator.'
                    : register
                      ? 'Create an account to explore opportunities.'
                      : `Sign in to your ${portalTitles[portal]} workspace.`}
              </p>
              <form className="form-stack auth-form" onSubmit={handleSubmit(submit)}>
                {register && (
                  <div className="form-grid">
                    <FormField label="First name" error={errors.firstName?.message}>
                      <input autoComplete="given-name" {...bind('firstName')} />
                    </FormField>
                    <FormField label="Last name" error={errors.lastName?.message}>
                      <input autoComplete="family-name" {...bind('lastName')} />
                    </FormField>
                  </div>
                )}
                <FormField label="Work email" error={errors.email?.message}>
                  <input type="email" autoComplete="email" placeholder="you@company.com" {...bind('email')} />
                </FormField>
                {invitedRegistration && (
                  <FormField label="Invitation token" error={errors.invitationToken?.message} hint="Your invitation link should fill this automatically.">
                    <input type="password" autoComplete="off" placeholder="Invitation token" {...bind('invitationToken')} />
                  </FormField>
                )}
                {!forgot && (
                  <FormField label="Password" error={errors.password?.message}>
                    <input type="password" autoComplete={register ? 'new-password' : 'current-password'} placeholder="At least 8 characters" {...bind('password')} />
                  </FormField>
                )}
                <button className="button button-primary button-wide" type="submit" disabled={submitting}>
                  {submitting ? 'Please wait…' : forgot ? 'Send reset code' : register ? 'Create account' : 'Sign in'}
                  <ArrowRight size={16} />
                </button>
              </form>
              {!forgot && (
                <p className="auth-switch">
                  {register
                    ? 'Already have an account?'
                    : portal === 'candidate'
                      ? 'New to this workspace?'
                      : ['employee', 'manager'].includes(portal)
                        ? 'Have an invitation?'
                        : 'Need a different portal?'}{' '}
                  <NavLink to={register ? `/${portal}/login` : ['candidate', 'employee', 'manager'].includes(portal) ? `/${portal}/register` : '/'}>
                    {register
                      ? 'Sign in'
                      : portal === 'candidate'
                        ? 'Create account'
                        : ['employee', 'manager'].includes(portal)
                          ? 'Accept invitation'
                          : 'Choose workspace'}
                  </NavLink>
                </p>
              )}
              {!register && (
                <p className="auth-switch">
                  {forgot
                    ? <NavLink to={`/${portal}/login`}>Back to sign in</NavLink>
                    : <NavLink to={`/${portal}/forgot-password`}>Forgot password?</NavLink>}
                </p>
              )}
              {register && portal === 'candidate' && (
                <p className="auth-note">
                  Candidate registration is public. Admin and HR accounts are created by an authorized administrator.
                </p>
              )}
              {register && invitedRegistration && (
                <p className="auth-note">No invitation? Contact your HR team or administrator to request access.</p>
              )}
            </>
          )}
        </div>
        <footer className="auth-footer">© {APP_STARTED_AT.getFullYear()} Northstar · Secure workforce management</footer>
      </section>
    </main>
  )
}

function OtpVerification({ challenge, onVerified, onChangeEmail }) {
  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [challengeId, setChallengeId] = useState(challenge.challengeId)
  const [submitting, setSubmitting] = useState(false)
  const [seconds, setSeconds] = useState(() =>
    Math.max(0, Math.ceil((new Date(challenge.resendAvailableAt) - Date.now()) / 1000))
  )
  const refs = useRef([])

  useEffect(() => {
    if (seconds <= 0) return undefined
    const timer = setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => clearInterval(timer)
  }, [seconds])

  const updateDigit = (index, value) => {
    const clean = value.replace(/\D/g, '')
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6).split('')
      setDigits((current) => current.map((_, i) => pasted[i] || ''))
      refs.current[Math.min(pasted.length, 5)]?.focus()
      return
    }
    setDigits((current) => current.map((digit, i) => i === index ? clean : digit))
    if (clean && index < 5) refs.current[index + 1]?.focus()
  }

  const verify = async () => {
    const otp = digits.join('')
    if (otp.length !== 6) {
      toast.error('Enter the complete 6-digit code')
      return
    }
    setSubmitting(true)
    try {
      const { data } = await api.post('/auth/verify-otp', {
        challengeId,
        otp,
      })
      onVerified(data)
    } catch (error) {
      toast.error(getApiError(error))
    } finally {
      setSubmitting(false)
    }
  }

  const resend = async () => {
    if (seconds > 0) return
    setSubmitting(true)
    try {
      const { data } = await api.post('/auth/resend-otp', { challengeId })
      setDigits(['', '', '', '', '', ''])
      setSeconds(60)
      setChallengeId(data.data.challengeId)
      toast.success('A new verification code was sent')
    } catch (error) {
      toast.error(getApiError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <p className="eyebrow">SECURE VERIFICATION</p>
      <h2>Enter verification code</h2>
      <p className="muted">
        We sent a 6-digit code to <strong>{challenge.email}</strong>. It expires in 5 minutes.
      </p>
      <div className="otp-inputs" aria-label="One-time password">
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(element) => { refs.current[index] = element }}
            value={digit}
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={6}
            aria-label={`Digit ${index + 1}`}
            onChange={(event) => updateDigit(index, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Backspace' && !digits[index] && index > 0) refs.current[index - 1]?.focus()
            }}
          />
        ))}
      </div>
      <button className="button button-primary button-wide" type="button" disabled={submitting} onClick={verify}>
        {submitting ? 'Verifying…' : 'Verify code'}
        <ArrowRight size={16} />
      </button>
      <div className="otp-actions">
        <button type="button" className="text-button" disabled={seconds > 0 || submitting} onClick={resend}>
          {seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}
        </button>
        <button type="button" className="text-button" onClick={onChangeEmail}>Change email</button>
      </div>
      <p className="auth-note">For security, Northstar will never ask you to share this code.</p>
    </>
  )
}

function ResetPasswordForm({ resetToken, portal, newPassword, confirmPassword, setNewPassword, setConfirmPassword }) {
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match')
      return
    }
    setSubmitting(true)
    try {
      await api.post('/auth/reset-password', { resetToken, newPassword })
      toast.success('Password changed successfully')
      navigate(`/${portal}/login`)
    } catch (error) {
      toast.error(getApiError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <p className="eyebrow">PASSWORD RESET</p>
      <h2>Choose a new password</h2>
      <p className="muted">Use at least 8 characters.</p>
      <form className="form-stack auth-form" onSubmit={submit}>
        <FormField label="New password">
          <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
        </FormField>
        <FormField label="Confirm password">
          <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        </FormField>
        <button className="button button-primary button-wide" type="submit" disabled={submitting}>
          {submitting ? 'Updating…' : 'Change password'}
          <ArrowRight size={16} />
        </button>
      </form>
    </>
  )
}

function FormField({ label, error, children, hint }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
      {error && <small className="field-error">{error}</small>}
    </label>
  )
}

function ModuleRoute({ moduleName }) {
  const { user } = useAuth()

  if (!user) return <Navigate to="/login" replace />

  const canonicalRole = normalizeRole(user.role)
  if (!moduleRoles[moduleName]?.includes(canonicalRole)) {
    return (
      <main className="boot-screen">
        <section className="empty-state">
          <div className="empty-icon"><ShieldCheck size={22} /></div>
          <h2>Access denied</h2>
          <p>Your account does not have permission to open this module.</p>
        </section>
      </main>
    )
  }

  return <AppShell moduleName={moduleName} />
}

/* ============================================================
   APP SHELL — Sidebar + Header + Content
   ============================================================ */
function AppShell({ moduleName } = {}) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileNav, setMobileNav] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [query, setQuery] = useState('')
  const [notifications, setNotifications] = useState([])
  const [unread, setUnread] = useState(0)
  const [chatUnread, setChatUnread] = useState(0)
  const [showNotifications, setShowNotifications] = useState(false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const profileRef = useRef(null)
  const notifRef = useRef(null)
  const globalSearchRef = useRef(null)
  const canonicalRole = normalizeRole(user.role)
  const allowed = canonicalRole === 'department_manager'
    ? managerNavigation
    : navigation.filter((item) => item.roles.includes(canonicalRole))
  const currentSegment = location.pathname.split('/').filter(Boolean)[1] || 'dashboard'
  const currentLabel = allowed.find((item) => item.id === currentSegment)?.label || 'Workspace'

  // Close dropdowns on outside click or Escape
  useEffect(() => {
    const handler = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) setShowProfileMenu(false)
      if (notifRef.current && !notifRef.current.contains(e.target)) setShowNotifications(false)
    }
    const esc = (e) => {
      if (e.key === 'Escape') {
        setShowProfileMenu(false)
        setShowNotifications(false)
        setMobileNav(false)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        globalSearchRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', handler); document.removeEventListener('keydown', esc) }
  }, [])

  // Load notification & chat unread badges on mount
  useEffect(() => {
    apiGet('/notifications', { params: { page: 1, limit: 6 } })
      .then(({ data }) => {
        setNotifications(data.data.notifications || [])
        setUnread(data.data.unreadCount || 0)
      })
      .catch(() => {})

    if (user.role !== 'candidate') {
      apiGet('/chat/unread-count')
        .then(({ data }) => setChatUnread(data.data.totalUnread || 0))
        .catch(() => {})
    }
  }, [user.role])

  const openNotifications = async () => {
    const next = !showNotifications
    setShowNotifications(next)
    setShowProfileMenu(false)
    if (next) {
      try {
        const { data } = await apiGet('/notifications', { params: { page: 1, limit: 6 } })
        setNotifications(data.data.notifications || [])
        setUnread(data.data.unreadCount || 0)
      } catch (error) { toast.error(getApiError(error)) }
    }
  }

  const markRead = async (item) => {
    if (item.isRead) return
    try {
      await api.patch(`/notifications/${item._id}/read`)
      setNotifications((items) => items.map((n) => n._id === item._id ? { ...n, isRead: true } : n))
      setUnread((v) => Math.max(0, v - 1))
    } catch (error) { toast.error(getApiError(error)) }
  }

  const handleLogout = async () => {
    setShowProfileMenu(false)
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="app-shell">
      {mobileNav && (
        <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)} />
      )}

      {/* ---- Sidebar ---- */}
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        <div className="sidebar-inner">
          <div className="brand">
            <span className="brand-mark"><ShieldCheck size={20} /></span>
            <span>Northstar<span className="brand-sub">People Operations</span></span>
            <button
              className="sidebar-collapse"
              type="button"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed((value) => !value)}
            >
              <ChevronDown size={14} className={sidebarCollapsed ? '' : 'collapse-open'} />
            </button>
          </div>
          <div className="workspace-label">WORKSPACE</div>
          <nav className="side-nav">
            {[...new Set(allowed.map((item) => item.group))].map((group) => {
              const groupItems = allowed.filter((item) => item.group === group)
              if (!groupItems.length) return null
              return (
                <div className="nav-group" key={group}>
                  <div className="nav-group-label">{group}</div>
                  {groupItems.map(({ id, label, icon: Icon }) => (
                    <NavLink
                      to={`/app/${id}`}
                      key={id}
                      title={sidebarCollapsed ? label : undefined}
                      onClick={() => setMobileNav(false)}
                      className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}
                    >
                      <Icon size={17} strokeWidth={1.8} />
                      <span>{label}</span>
                      {id === 'notifications' && unread > 0 && (
                        <span className="nav-count">{unread > 9 ? '9+' : unread}</span>
                      )}
                      {id === 'chat' && chatUnread > 0 && (
                        <span className="nav-count">{chatUnread > 9 ? '9+' : chatUnread}</span>
                      )}
                    </NavLink>
                  ))}
                </div>
              )
            })}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-help">
              <CircleHelp size={16} />
              <span>
                <b>Need a hand?</b>
                <small>Ask your workspace admin</small>
              </span>
            </div>
            <div className="sidebar-profile">
              <div className="avatar avatar-small">{initials(user)}</div>
              <div className="profile-copy">
                <b>{displayName(user)}</b>
                <small>{roleLabels[user.role] || user.role}</small>
              </div>
              <button className="icon-button sidebar-logout" aria-label="Log out" title="Log out" onClick={handleLogout}>
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ---- Main column ---- */}
      <div className="main-column">

        {/* ---- Top header ---- */}
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
            <Menu size={20} />
          </button>

          <nav className="breadcrumb" aria-label="Breadcrumb">
            <span>Workspace</span>
            <ChevronDown size={12} className="breadcrumb-separator" />
            <strong>{currentLabel}</strong>
          </nav>

          <label className="global-search">
            <Search size={15} />
            <input
              ref={globalSearchRef}
              placeholder="Search this page"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <kbd>Ctrl K</kbd>
          </label>

          <div className="top-actions">
            {/* Notifications */}
            <div className="notification-wrap" ref={notifRef}>
              <button
                className={`icon-button notification-button ${showNotifications ? 'icon-button-on' : ''}`}
                aria-label="Notifications"
                onClick={openNotifications}
              >
                <Bell size={18} />
                {unread > 0 && (
                  <span className="notification-dot">{unread > 9 ? '9+' : unread}</span>
                )}
              </button>
              {showNotifications && (
                <div className="notification-popover">
                  <div className="popover-heading">
                    <b>Notifications</b>
                    <NavLink to="/app/notifications" onClick={() => setShowNotifications(false)}>View all</NavLink>
                  </div>
                  {notifications.length ? (
                    notifications.slice(0, 5).map((n) => (
                      <button
                        className={`popover-item ${n.isRead ? '' : 'popover-unread'}`}
                        key={n._id}
                        onClick={() => markRead(n)}
                      >
                        <span className="popover-bullet" />
                        <span>
                          <b>{n.title}</b>
                          <small>{n.message}</small>
                          <small>{dateLabel(n.createdAt, true)}</small>
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="popover-empty">You&apos;re all caught up.</div>
                  )}
                </div>
              )}
            </div>

            <div className="top-divider" />

            {/* Profile dropdown */}
            <div className="profile-dropdown-wrap" ref={profileRef}>
              <div
                className="top-user"
                role="button"
                tabIndex={0}
                onClick={() => { setShowProfileMenu((v) => !v); setShowNotifications(false) }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { setShowProfileMenu((v) => !v) } }}
              >
                <div className="avatar">{initials(user)}</div>
                <div className="top-user-copy">
                  <b>{displayName(user)}</b>
                  <small>{roleLabels[user.role] || user.role}</small>
                </div>
                <ChevronDown size={15} className={`top-chevron ${showProfileMenu ? 'open' : ''}`} />
              </div>

              {showProfileMenu && (
                <div className="profile-dropdown">
                  <div className="dropdown-header">
                    <div className="dropdown-header-name">{displayName(user)}</div>
                    <div className="dropdown-header-email">{user.email}</div>
                    <span className="dropdown-header-role">{roleLabels[user.role] || user.role}</span>
                  </div>
                  <div className="dropdown-menu">
                    {user.role === 'candidate' && (
                      <NavLink
                        to="/app/candidate-profile"
                        className="dropdown-item"
                        onClick={() => setShowProfileMenu(false)}
                      >
                        <User size={15} />
                        My Profile
                      </NavLink>
                    )}
                    <NavLink
                      to="/app/settings"
                      className="dropdown-item"
                      onClick={() => setShowProfileMenu(false)}
                    >
                      <Settings2 size={15} />
                      Settings
                    </NavLink>
                    <div className="dropdown-divider" />
                    <button className="dropdown-item dropdown-item-danger" onClick={handleLogout}>
                      <LogOut size={15} />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* ---- Page content ---- */}
        <main className="content-area">
          <Routes>
            {moduleName && (
              <Route
                path="*"
                element={
                  moduleName === 'employee'
                    ? <Navigate to="/app/dashboard" replace />
                    : <Dashboard />
                }
              />
            )}
            <Route
              index
              element={
                <Navigate
                  to={user.role === 'candidate' ? 'jobs' : 'dashboard'}
                  replace
                />
              }
            />
            <Route
              path="dashboard"
              element={
                user.role === 'candidate'
                  ? <Navigate to="../jobs" replace />
                  : <Dashboard />
              }
            />
            <Route path=":section" element={<SectionRoute query={query} onChatUnreadChange={setChatUnread} />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

/* ============================================================
   SECTION ROUTER
   ============================================================ */
function SectionRoute({ query, onChatUnreadChange }) {
  const { section } = useParams()
  const { user } = useAuth()
  const canonicalRole = normalizeRole(user.role)
  if (section === 'calendar') {
    if (!['super_admin', 'hr_manager', 'recruiter', 'department_manager', 'employee'].includes(canonicalRole)) {
      return (
        <section className="page">
          <div className="empty-state">
            <div className="empty-icon"><ShieldCheck size={24} /></div>
            <h2>Page not available</h2>
            <p>Your role does not have access to this section.</p>
          </div>
        </section>
      )
    }
    return <Navigate to={canonicalRole === 'recruiter' ? '/app/interviews' : '/app/meetings'} replace />
  }
  const item = navigation.find((e) => e.id === section)
  if (!item || !item.roles.includes(canonicalRole)) {
    return (
      <section className="page">
        <div className="empty-state">
          <div className="empty-icon"><ShieldCheck size={24} /></div>
          <h2>Page not available</h2>
          <p>Your role does not have access to this section.</p>
        </div>
      </section>
    )
  }
  if (section === 'dashboard') return <Dashboard />
  if (section === 'departments' && canonicalRole === 'department_manager') return <ManagerDashboard />
  if (section === 'profile' && canonicalRole === 'department_manager') return <ManagerProfilePage user={user} />
  if (section === 'settings') return <SettingsPage />
  if (section === 'chat') return <ChatPage currentUser={user} onUnreadChange={onChatUnreadChange} />
  if (section === 'manager-directory') return <ManagerDirectoryPage currentUser={user} />
  if (section === 'tasks') return <TaskPage key={section} user={user} />
  if (section === 'task-reviews') return <TaskPage key={section} user={user} initialStatus="Under Review" />
  if (section === 'meetings') return <MeetingPage user={user} />
  if (section === 'hr-management') return <Navigate to="/app/employees" replace />
  if (section === 'recruitment') return <Navigate to="/app/applications" replace />
  if (section === 'reports') return <Dashboard />
  if (section === 'users') return <InviteAccountsPage />
  if (['onboarding', 'documents', 'users', 'audit-logs'].includes(section)) {
    return <ModuleConfigurationPage section={section} />
  }
  return <DataPage key={section} section={section} query={query} />
}

function ModuleConfigurationPage({ section }) {
  const item = navigation.find((entry) => entry.id === section)
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MODULE</p>
          <h1>{item?.label || 'Module'}</h1>
          <p className="page-subtitle">This authorized module is not yet connected to its backend workflow.</p>
        </div>
      </div>
      <section className="empty-state">
        <div className="empty-icon"><ShieldCheck size={22} /></div>
        <h2>No workflow configured</h2>
        <p>No sample or fabricated records are shown. Configure the corresponding database module before production use.</p>
      </section>
    </div>
  )
}

function InviteAccountsPage() {
  const { user } = useAuth()
  const [role, setRole] = useState('employee')
  const [email, setEmail] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [department, setDepartment] = useState('')
  const [designation, setDesignation] = useState('')
  const [employmentType, setEmploymentType] = useState('Full-time')
  const [joiningDate, setJoiningDate] = useState('')
  const [departments, setDepartments] = useState([])
  const [loadingDepartments, setLoadingDepartments] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    apiGet('/departments', { params: { page: 1, limit: 100 } })
      .then(({ data }) => setDepartments(data.data.departments || []))
      .catch((error) => toast.error(getApiError(error)))
      .finally(() => setLoadingDepartments(false))
  }, [])

  const activeDepartments = departments.filter((entry) => entry.status !== 'Inactive')
  const managerDepartments = activeDepartments.filter((entry) => !entry.manager)

  const submit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    const body = { email, role }
    if (role === 'employee') {
      Object.assign(body, { employeeId, department, designation, employmentType })
      if (joiningDate) body.joiningDate = joiningDate
    } else if (role === 'department_manager') {
      body.department = department
    }
    try {
      await api.post('/auth/invitations', body)
      toast.success(`Invitation sent to ${email}`)
      setEmail('')
      setEmployeeId('')
      setDepartment('')
      setDesignation('')
      setJoiningDate('')
    } catch (error) {
      toast.error(getApiError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Account invitations</h1>
          <p className="page-subtitle">Invite accounts with roles assigned by the server, not chosen during signup.</p>
        </div>
      </div>
      <section className="panel profile-panel">
        <div className="panel-heading">
          <div><h2>Send an invitation</h2><p>Invitation links expire after 48 hours and require email OTP verification.</p></div>
        </div>
        <form className="form-stack" onSubmit={submit}>
          <div className="form-grid">
            <FormField label="Account type">
              <select value={role} onChange={(event) => { setRole(event.target.value); setDepartment('') }}>
                <option value="employee">Employee</option>
                <option value="department_manager">Department Manager</option>
                {user.role === 'super_admin' && <option value="hr_manager">HR Manager</option>}
                {user.role === 'super_admin' && <option value="super_admin">Super Admin</option>}
              </select>
            </FormField>
            <FormField label="Work email">
              <input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </FormField>
            {role === 'department_manager' && (
              <FormField label="Department to manage">
                <select
                  required
                  disabled={loadingDepartments || managerDepartments.length === 0}
                  value={department}
                  onChange={(event) => setDepartment(event.target.value)}
                >
                  <option value="">
                    {loadingDepartments
                      ? 'Loading departments…'
                      : managerDepartments.length
                        ? 'Select department'
                        : 'No unassigned departments'}
                  </option>
                  {managerDepartments.map((entry) => <option key={entry._id} value={entry._id}>{entry.name}</option>)}
                </select>
                <small>The manager will be assigned after they complete registration.</small>
              </FormField>
            )}
            {role === 'employee' && (
              <>
                <FormField label="Employee ID">
                  <input required value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} />
                </FormField>
                <FormField label="Department">
                  <select required disabled={loadingDepartments} value={department} onChange={(event) => setDepartment(event.target.value)}>
                    <option value="">{loadingDepartments ? 'Loading departments…' : 'Select department'}</option>
                    {departments.map((entry) => <option key={entry._id} value={entry._id}>{entry.name}</option>)}
                  </select>
                </FormField>
                <FormField label="Designation">
                  <input required value={designation} onChange={(event) => setDesignation(event.target.value)} />
                </FormField>
                <FormField label="Employment type">
                  <select value={employmentType} onChange={(event) => setEmploymentType(event.target.value)}>
                    {['Full-time', 'Part-time', 'Contract', 'Internship'].map((type) => <option key={type}>{type}</option>)}
                  </select>
                </FormField>
                <FormField label="Joining date">
                  <input type="date" value={joiningDate} onChange={(event) => setJoiningDate(event.target.value)} />
                </FormField>
              </>
            )}
          </div>
          <div className="modal-actions">
            <span className="form-footnote">The new account activates only after the invitee verifies their email.</span>
            <button
              className="button button-primary"
              type="submit"
              disabled={
                submitting ||
                (role === 'employee' && loadingDepartments) ||
                (role === 'department_manager' && (loadingDepartments || !managerDepartments.length))
              }
            >
              {submitting ? 'Sending…' : 'Send invitation'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

/* ============================================================
   DASHBOARD
   ============================================================ */
function Dashboard() {
  const { user } = useAuth()
  if (user.role === 'employee') return <EmployeeDashboard />
  if (user.role === 'department_manager') return <ManagerDashboard />
  return <CompanyDashboard />
}

function ManagerDashboard() {
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiGet('/dashboard/manager')
      .then(({ data }) => {
        if (active) setDashboard(data.data)
      })
      .catch((err) => {
        if (active) setError(getApiError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  if (loading) return <div className="page"><LoadingState /></div>
  if (error) return <div className="page"><ErrorBanner message={error} /></div>
  if (!dashboard) return null

  if (dashboard.assignmentMissing || dashboard.assignmentConflict) {
    return (
      <div className="page">
        <div className="page-heading">
          <div>
            <p className="eyebrow">DEPARTMENT MANAGER</p>
            <h1>Department assignment needed</h1>
          </div>
        </div>
        <div className="empty-state">
          <div className="empty-icon"><ShieldCheck size={24} /></div>
          <h2>{dashboard.assignmentConflict ? 'Department assignment needs attention' : 'You have not been assigned to a department yet.'}</h2>
          {dashboard.assignmentConflict
            ? <p>Your account is assigned to multiple departments. Please contact HR or Super Admin.</p>
            : <p>You have not been assigned to a department yet. Please contact HR or Super Admin.</p>}
        </div>
      </div>
    )
  }

  if (
    !dashboard.department ||
    !dashboard.employeeSummary ||
    !dashboard.tasks?.summary ||
    !dashboard.attendance?.today ||
    !dashboard.attendance?.month ||
    !Array.isArray(dashboard.employeeDirectory) ||
    !Array.isArray(dashboard.pendingLeaveRequests)
  ) {
    return (
      <div className="page">
        <div className="page-heading">
          <div>
            <p className="eyebrow">DEPARTMENT MANAGER</p>
            <h1>Dashboard unavailable</h1>
          </div>
        </div>
        <div className="empty-state error-state">
          <div className="empty-icon"><CircleHelp size={22} /></div>
          <h2>Manager dashboard data is incomplete</h2>
          <p>The API did not return this manager&apos;s department details. Restart the backend and verify this account&apos;s role and department assignment.</p>
        </div>
      </div>
    )
  }

  const { department, employeeSummary, employeeDirectory, tasks, attendance, pendingLeaveRequests } = dashboard
  const managerName = department.manager
    ? `${department.manager.firstName} ${department.manager.lastName}`.trim()
    : 'Not available'
  const metrics = [
    { title: 'Total employees', value: employeeSummary.total, icon: Users, tone: 'blue' },
    { title: 'Active employees', value: employeeSummary.active, icon: Users, tone: 'green' },
    { title: 'Team tasks', value: tasks.summary.total, icon: ClipboardCheck, tone: 'violet' },
    { title: 'Pending leave requests', value: dashboard.pendingLeaveCount, icon: CalendarDays, tone: 'amber' },
  ]

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">DEPARTMENT MANAGER</p>
          <h1>{department.name}</h1>
          <p className="page-subtitle">Department Manager: {managerName}</p>
        </div>
        <div className="today-label"><CalendarDays size={15} />{dateLabel(APP_STARTED_AT)}</div>
      </div>

      <section className="metric-grid">
        {metrics.map(({ title, value, icon: Icon, tone }) => (
          <article className="metric-card" key={title}>
            <div className={`metric-icon metric-${tone}`}><Icon size={18} /></div>
            <p>{title}</p>
            <strong>{value ?? 0}</strong>
          </article>
        ))}
      </section>

      <section className="dashboard-grid">
        <article className="panel">
          <div className="panel-heading">
            <div><h2>Employee directory</h2><p>Active employees in {department.name}</p></div>
            <NavLink className="text-link" to="/app/employees">View directory <ArrowRight size={14} /></NavLink>
          </div>
          {employeeDirectory.length ? (
            <div className="table-card">
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Employee</th><th>Designation</th><th>Tasks</th><th>Progress</th></tr></thead>
                  <tbody>
                    {employeeDirectory.map((employee) => (
                      <tr key={employee._id}>
                        <td>
                          <div className="primary-cell">
                            <b>{employee.firstName} {employee.lastName}</b>
                            <small>{employee.employeeId} · {employee.email}</small>
                            <small>{employee.employmentType} · Joined {dateLabel(employee.joiningDate)}</small>
                          </div>
                        </td>
                        <td>{employee.designation}</td>
                        <td>{employee.taskProgress.completed}/{employee.taskProgress.total} complete</td>
                        <td>
                          <progress
                            className="task-progress-bar"
                            max="100"
                            value={Math.round(employee.taskProgress.averageProgress || 0)}
                            aria-label={`${employee.firstName} task progress`}
                          />
                          <small>{Math.round(employee.taskProgress.averageProgress || 0)}%</small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="empty-state"><h2>No active employees</h2><p>Active employees assigned to this department will appear here.</p></div>
          )}
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Team attendance</h2><p>Recorded attendance for {department.name}</p></div>
            <NavLink className="text-link" to="/app/attendance">View attendance <ArrowRight size={14} /></NavLink>
          </div>
          <div className="employee-dashboard-list">
            {[
              ['Present today', attendance.today.present],
              ['Absent today', attendance.today.absent],
              ['Half-day today', attendance.today.halfDay],
              ['On leave today', attendance.today.onLeave],
              ['Not recorded today', attendance.today.notRecorded],
              ['Present this month', attendance.month.present],
            ].map(([label, count]) => (
              <div className="employee-dashboard-row" key={label}><span>{label}</span><b>{count}</b></div>
            ))}
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Team task progress</h2><p>Progress across active department employees</p></div>
            <NavLink className="text-link" to="/app/tasks">View tasks <ArrowRight size={14} /></NavLink>
          </div>
          <div className="employee-dashboard-list">
            {[
              ['To do', tasks.summary.pending],
              ['In progress', tasks.summary.inProgress],
              ['Under review', tasks.summary.underReview],
              ['Completed', tasks.summary.completed],
            ].map(([label, count]) => (
              <div className="employee-dashboard-row" key={label}><span>{label}</span><b>{count}</b></div>
            ))}
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Pending leave requests</h2><p>Latest requests from your department</p></div>
            <NavLink className="text-link" to="/app/leaves">Review requests <ArrowRight size={14} /></NavLink>
          </div>
          {pendingLeaveRequests.length ? (
            <div className="employee-dashboard-list">
              {pendingLeaveRequests.map((request) => (
                <div className="employee-dashboard-row" key={request._id}>
                  <span>
                    <b>{request.employee?.user?.firstName} {request.employee?.user?.lastName}</b>
                    <small>{request.leaveType} · {dateLabel(request.startDate)} – {dateLabel(request.endDate)}</small>
                  </span>
                  <StatusPill value={request.status} />
                </div>
              ))}
            </div>
          ) : <p className="employee-dashboard-meta">No pending leave requests.</p>}
        </article>
      </section>
    </div>
  )
}

function ManagerProfilePage({ user }) {
  const [department, setDepartment] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiGet('/dashboard/manager')
      .then(({ data }) => {
        if (active) setDepartment(data.data.department || null)
      })
      .catch((err) => {
        if (active) setError(getApiError(err))
      })
    return () => { active = false }
  }, [])

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR ACCOUNT</p>
          <h1>My Profile</h1>
          <p className="page-subtitle">Your Department Manager account details.</p>
        </div>
      </div>
      {error && <ErrorBanner message={error} />}
      <section className="panel profile-panel">
        <div className="employee-dashboard-list">
          <div className="employee-dashboard-row"><span>Full name</span><b>{user.firstName} {user.lastName}</b></div>
          <div className="employee-dashboard-row"><span>Email</span><b>{user.email}</b></div>
          <div className="employee-dashboard-row"><span>Role</span><b>Department Manager</b></div>
          <div className="employee-dashboard-row"><span>Department</span><b>{department?.name || 'Not assigned'}</b></div>
        </div>
        <div className="page-actions">
          <NavLink className="button button-secondary" to="/app/settings">Account settings</NavLink>
        </div>
      </section>
    </div>
  )
}

function EmployeeDashboard() {
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false)

  useEffect(() => {
    let active = true
    apiGet('/dashboard')
      .then(({ data }) => {
        if (active) setDashboard(data.data)
      })
      .catch((err) => {
        if (active) setError(getApiError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [refresh])

  const updateAttendance = async () => {
    const action = dashboard?.attendance?.today?.checkIn
      ? 'check-out'
      : 'check-in'
    setAttendanceSubmitting(true)
    try {
      const { data } = await api.post(`/attendance/${action}`)
      toast.success(data.message)
      setRefresh((value) => value + 1)
    } catch (err) {
      toast.error(getApiError(err))
    } finally {
      setAttendanceSubmitting(false)
    }
  }

  if (loading) return <div className="page"><LoadingState /></div>
  if (error) {
    return (
      <div className="page">
        <ErrorBanner message={error} />
      </div>
    )
  }
  if (!dashboard) return null

  const { profile, attendance, leave, team, notifications, tasks, meetings } = dashboard
  const todayAttendance = attendance.today
  const canUpdateAttendance = !todayAttendance?.checkOut
  const stats = [
    { title: 'Assigned tasks', value: tasks.summary.total, icon: ClipboardCheck, tone: 'blue' },
    { title: 'Due today', value: tasks.summary.dueToday, icon: CalendarDays, tone: 'violet' },
    { title: 'Completed tasks', value: tasks.summary.completed, icon: Users, tone: 'green' },
    { title: 'Overdue tasks', value: tasks.summary.overdue, icon: Clock3, tone: 'amber' },
  ]

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">EMPLOYEE WORKSPACE</p>
          <h1>Good {timeGreeting()}, {profile.firstName || 'there'}</h1>
          <p className="page-subtitle">
            {profile.designation} · {profile.department.name}
          </p>
        </div>
        <div className="today-label"><CalendarDays size={15} />{dateLabel(APP_STARTED_AT)}</div>
      </div>

      <section className="metric-grid employee-metric-grid">
        {stats.map(({ title, value, icon: Icon, tone }) => (
          <article className="metric-card" key={title}>
            <div className={`metric-icon metric-${tone}`}><Icon size={18} /></div>
            <p>{title}</p>
            <strong>{value ?? 0}</strong>
          </article>
        ))}
      </section>

      <section className="employee-dashboard-grid">
        <article className="panel">
          <div className="panel-heading">
            <div><h2>My Tasks for Today</h2><p>Your due, active, and overdue tasks</p></div>
            <NavLink className="text-link" to="/app/tasks">View all tasks <ArrowRight size={14} /></NavLink>
          </div>
          {tasks.today.length ? (
            <div className="employee-dashboard-list">
              {tasks.today.map((task) => (
                <div className="employee-dashboard-task" key={task._id}>
                  <div className="employee-dashboard-row">
                    <span><b>{task.title}</b><small>{task.description}</small></span>
                    <StatusPill value={task.status} />
                  </div>
                  <div className="employee-task-meta">
                    <span>{task.priority} priority</span>
                    <span>Due {dateLabel(new Date(task.dueDate))}</span>
                    <span>{task.progress}%</span>
                  </div>
                  <progress className="task-progress-bar" max="100" value={task.progress} aria-label={`${task.title} progress`} />
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state employee-task-empty">
              <h2>No tasks due today</h2>
              <p>New tasks assigned to you will appear here.</p>
            </div>
          )}
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Upcoming meetings</h2><p>Meetings you’re invited to</p></div>
            <NavLink className="text-link" to="/app/meetings">View all <ArrowRight size={14} /></NavLink>
          </div>
          <div className="employee-dashboard-list">
            {meetings?.length ? meetings.map((meeting) => (
              <div className="employee-dashboard-row" key={meeting._id}>
                <span>
                  <b>{meeting.title}</b>
                  <small>{dateLabel(meeting.startAt, true)} · {meeting.mode}{meeting.location ? ` · ${meeting.location}` : ''}</small>
                </span>
                {meeting.meetingLink && (
                  <a className="text-link" href={meeting.meetingLink} target="_blank" rel="noreferrer">Join</a>
                )}
              </div>
            )) : <p className="employee-dashboard-meta">No upcoming meetings scheduled.</p>}
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Attendance</h2><p>Today and your current month summary</p></div>
            <NavLink className="text-link" to="/app/attendance">View attendance <ArrowRight size={14} /></NavLink>
          </div>
          <div className="employee-dashboard-row">
            <div>
              <StatusPill value={todayAttendance?.status || 'Not recorded'} />
              <p className="employee-dashboard-meta">
                Check in: {timeLabel(todayAttendance?.checkIn)} · Check out: {timeLabel(todayAttendance?.checkOut)}
              </p>
            </div>
            <button
              className={`button ${todayAttendance?.checkIn ? 'button-secondary' : 'button-primary'}`}
              type="button"
              onClick={updateAttendance}
              disabled={!canUpdateAttendance || attendanceSubmitting}
            >
              {attendanceSubmitting
                ? 'Saving…'
                : todayAttendance?.checkOut
                  ? 'Completed today'
                  : todayAttendance?.checkIn
                    ? 'Check out'
                    : 'Check in'}
            </button>
          </div>
          <div className="employee-dashboard-list">
            <div className="employee-dashboard-row"><span>Present days</span><b>{attendance.month.presentDays}</b></div>
            <div className="employee-dashboard-row"><span>Absent days</span><b>{attendance.month.absentDays}</b></div>
            <div className="employee-dashboard-row"><span>Half days</span><b>{attendance.month.halfDays}</b></div>
            <div className="employee-dashboard-row"><span>Hours recorded</span><b>{attendance.month.workingHours}</b></div>
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Leave</h2><p>Your leave requests and upcoming approved leave</p></div>
            <NavLink className="text-link" to="/app/leaves">View leave <ArrowRight size={14} /></NavLink>
          </div>
          <div className="employee-dashboard-list">
            <div className="employee-dashboard-row"><span>Pending</span><b>{leave.summary.pending}</b></div>
            <div className="employee-dashboard-row"><span>Approved</span><b>{leave.summary.approved}</b></div>
            <div className="employee-dashboard-row"><span>Rejected</span><b>{leave.summary.rejected}</b></div>
          </div>
          {leave.upcoming.length ? (
            <div className="employee-dashboard-list employee-dashboard-upcoming">
              {leave.upcoming.map((request) => (
                <div className="employee-dashboard-row" key={`${request.startDate}-${request.endDate}`}>
                  <span>{request.leaveType} · {dateLabel(new Date(request.startDate))}–{dateLabel(new Date(request.endDate))}</span>
                  <b>{request.leaveDays} day(s)</b>
                </div>
              ))}
            </div>
          ) : (
            <p className="employee-dashboard-meta">No upcoming approved leave.</p>
          )}
          <div className="page-actions">
            <NavLink className="button button-primary" to="/app/leaves">Apply for leave</NavLink>
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>My department</h2><p>{profile.department.name}</p></div>
          </div>
          {team.manager && (
            <div className="employee-dashboard-row">
              <span>Department manager</span>
              <b>{team.manager.firstName} {team.manager.lastName}</b>
            </div>
          )}
          <div className="employee-dashboard-list">
            {team.members.length ? team.members.map((member) => (
              <div className="employee-dashboard-row" key={`${member.firstName}-${member.lastName}-${member.designation}`}>
                <span>{member.firstName} {member.lastName}</span>
                <small>{member.designation}</small>
              </div>
            )) : <p className="employee-dashboard-meta">No other active teammates yet.</p>}
          </div>
          <div className="page-actions">
            <NavLink className="button button-secondary" to="/app/chat">Open department chat</NavLink>
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div><h2>Recent notifications</h2><p>Your latest updates</p></div>
            <NavLink className="text-link" to="/app/notifications">View all <ArrowRight size={14} /></NavLink>
          </div>
          <div className="employee-dashboard-list">
            {notifications.length ? notifications.map((notification) => (
              <div className="employee-dashboard-row" key={notification._id}>
                <span>
                  <b>{notification.title}</b>
                  <small>{notification.message}</small>
                </span>
                {!notification.isRead && <StatusPill value="New" />}
              </div>
            )) : <p className="employee-dashboard-meta">No notifications yet.</p>}
          </div>
        </article>
      </section>

      <section className="panel employee-dashboard-actions">
        <div className="panel-heading">
          <div><h2>Quick actions</h2><p>Continue with a common task</p></div>
        </div>
        <div className="page-actions">
          <NavLink className="button button-secondary" to="/app/chat">Messages</NavLink>
          <NavLink className="button button-secondary" to="/app/settings">My settings</NavLink>
        </div>
      </section>
    </div>
  )
}

function CompanyDashboard() {
  const { user } = useAuth()
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    apiGet('/dashboard')
      .then(({ data }) => setDashboard(data.data))
      .catch((err) => setError(getApiError(err)))
      .finally(() => setLoading(false))
  }, [])

  const applicationData = (dashboard?.applicationStats || []).map((item) => ({ name: item._id || 'Other', count: item.count }))
  const attendanceData   = (dashboard?.attendanceStats   || []).map((item) => ({ name: item._id || 'Other', value: item.count }))
  const totalApplications = dashboard?.totals?.totalApplications || 0

  const topStats = [
    { title: 'Active employees',  value: dashboard?.totals?.totalEmployees,          icon: Users,            tone: 'blue' },
    { title: 'Open positions',    value: dashboard?.totals?.totalOpenJobs,            icon: BriefcaseBusiness, tone: 'violet' },
    { title: 'Applications',      value: totalApplications,                           icon: ArrowDownToLine,   tone: 'green' },
    { title: 'Pending leave',     value: dashboard?.leaveRequests?.pendingLeaveRequests, icon: CalendarDays,  tone: 'amber' },
  ]

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">OVERVIEW</p>
          <h1>Good {timeGreeting()}, {user.firstName || 'there'}</h1>
          <p className="page-subtitle">Here&apos;s what&apos;s happening across your people and hiring operations.</p>
        </div>
        <div className="today-label"><CalendarDays size={15} />{dateLabel(APP_STARTED_AT)}</div>
      </div>

      {error && <ErrorBanner message={error} />}

      {loading ? <LoadingState /> : dashboard && (
        <>
          <section className="metric-grid">
            {topStats.map(({ title, value, icon: Icon, tone }) => (
              <article className="metric-card" key={title}>
                <div className={`metric-icon metric-${tone}`}><Icon size={18} /></div>
                <p>{title}</p>
                <strong>{value ?? 0}</strong>
                <span className="metric-foot">Current overview</span>
              </article>
            ))}
          </section>
          <section className="dashboard-grid">
            <article className="panel chart-panel">
              <div className="panel-heading">
                <div><h2>Application pipeline</h2><p>Current applications by status</p></div>
                <span className="quiet-tag">{totalApplications} total</span>
              </div>
              <Suspense fallback={<ChartLoading />}>
                <ApplicationChart data={applicationData} />
              </Suspense>
            </article>
            <article className="panel attendance-panel">
              <div className="panel-heading">
                <div><h2>Attendance snapshot</h2><p>Records by attendance status</p></div>
              </div>
              <Suspense fallback={<ChartLoading />}>
                <AttendanceChart data={attendanceData} />
              </Suspense>
            </article>
          </section>
          <section className="panel interview-panel">
            <div className="panel-heading">
              <div><h2>Upcoming interviews</h2><p>Scheduled conversations with candidates</p></div>
              <NavLink className="text-link" to="/app/interviews">View schedule <ArrowRight size={14} /></NavLink>
            </div>
            <InterviewRows interviews={dashboard.upcomingInterviews || []} />
          </section>
        </>
      )}
    </div>
  )
}

function timeGreeting() {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
}

function timeLabel(value) {
  return value
    ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '—'
}

/* ============================================================
   DATA PAGE  (all list sections)
   ============================================================ */
function DataPage({ section, query }) {
  const { user } = useAuth()
  const [items, setItems]           = useState([])
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState('')
  const [refresh, setRefresh]       = useState(0)
  const [modal, setModal]           = useState(null)
  const [departments, setDepartments] = useState([])
  const [managers, setManagers] = useState([])
  const [managerOptionsError, setManagerOptionsError] = useState('')
  const [applications, setApplications] = useState([])
  const [profile, setProfile]       = useState(null)
  const [unread, setUnread]         = useState(0)

  // Toolbar filters (jobs)
  const [filterDept, setFilterDept]   = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterType, setFilterType]   = useState('')
  const [toolbarSearch, setToolbarSearch] = useState('')

  const info = sectionInfo[section]

  // Main data fetch
  useEffect(() => {
    let active = true
    if (section === 'candidate-profile') return () => { active = false }
    const params = { page: 1, limit: 100 }
    if (query.trim()) params.search = query.trim()
    apiGet(info.endpoint, { params }).then(({ data }) => {
      if (!active) return
      const result = data.data
      setError('')
      setItems(Array.isArray(result[info.key]) ? result[info.key] : [])
      if (section === 'notifications') setUnread(result.unreadCount || 0)
    }).catch((err) => {
      if (active) setError(getApiError(err))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [info.endpoint, info.key, query, refresh, section])

  // Supporting data
  useEffect(() => {
    if (section === 'jobs') {
      apiGet('/departments', { params: { page: 1, limit: 100 } })
        .then(({ data }) => setDepartments(data.data.departments || []))
        .catch(() => {})
    }
    if (section === 'interviews') {
      apiGet('/applications', { params: { page: 1, limit: 100 } })
        .then(({ data }) => setApplications(data.data.applications || []))
        .catch(() => {})
    }
    if (section === 'departments' && ['super_admin', 'hr_manager'].includes(user.role)) {
      apiGet('/departments/managers')
        .then(({ data }) => {
          setManagers(data.data.managers || [])
          setManagerOptionsError('')
        })
        .catch((err) => setManagerOptionsError(getApiError(err)))
    }
  }, [section, user.role])

  // Candidate profile fetch
  useEffect(() => {
    if (section !== 'candidate-profile') return
    apiGet('/candidates/me')
      .then(({ data }) => setProfile(data.data.candidate))
      .catch((err) => {
        if (err.response?.status !== 404) toast.error(getApiError(err))
      })
  }, [section])

  const reload = () => setRefresh((v) => v + 1)

  const canCreate = ['jobs', 'departments', 'leaves', 'interviews'].includes(section) && (
    section === 'jobs'        ? ['super_admin', 'hr_manager', 'recruiter'].includes(user.role)
    : section === 'departments' ? ['super_admin', 'hr_manager'].includes(user.role)
    : section === 'leaves'      ? user.role === 'employee'
    : ['super_admin', 'hr_manager', 'recruiter'].includes(user.role)
  )

  if (section === 'candidate-profile') {
    return (
      <CandidateProfilePage
        profile={profile}
        onSave={async (payload) => {
          const { data } = await api.put('/candidates/me', payload)
          setProfile(data.data.candidate)
          toast.success('Candidate profile saved')
        }}
      />
    )
  }

  // Client-side filtering
  let filteredItems = items.filter((item) => queryMatches(item, query))
  if (section === 'jobs') {
    if (toolbarSearch) filteredItems = filteredItems.filter((j) => JSON.stringify(j).toLowerCase().includes(toolbarSearch.toLowerCase()))
    if (filterDept)   filteredItems = filteredItems.filter((j) => j.department?._id === filterDept || j.department === filterDept)
    if (filterStatus) filteredItems = filteredItems.filter((j) => j.status === filterStatus)
    if (filterType)   filteredItems = filteredItems.filter((j) => j.employmentType === filterType)
  }

  // Job summary counts
  const jobSummary = section === 'jobs' ? {
    total:  items.length,
    open:   items.filter((j) => j.status === 'Open').length,
    closed: items.filter((j) => j.status === 'Closed').length,
  } : null

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PEOPLE OPERATIONS</p>
          <h1>{info.title}</h1>
          <p className="page-subtitle">{info.subtitle}</p>
        </div>
        <div className="page-actions">
          {section === 'attendance' && user.role === 'employee' && (
            <>
              <button className="button button-secondary" onClick={() => doAction('/attendance/check-in', 'POST', {}, reload)}>Check in</button>
              <button className="button button-primary"   onClick={() => doAction('/attendance/check-out', 'POST', {}, reload)}>Check out</button>
            </>
          )}
          {canCreate && (
            <button className="button button-primary" onClick={() => setModal({ type: 'create' })}>
              <Plus size={15} />{createLabel(section)}
            </button>
          )}
          {section === 'notifications' && unread > 0 && (
            <button className="button button-secondary" onClick={async () => {
              try { await api.patch('/notifications/read-all'); toast.success('All notifications marked as read'); reload() }
              catch (err) { toast.error(getApiError(err)) }
            }}>Mark all read</button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} />}
      {section === 'departments' && managerOptionsError && (
        <ErrorBanner message={`Could not load Department Manager options: ${managerOptionsError}`} />
      )}

      {/* Jobs toolbar + summary */}
      {section === 'jobs' && !loading && !error && (
        <>
          <div className="summary-cards">
            <div className="summary-card">
              <div className="summary-card-label">Total Jobs</div>
              <div className="summary-card-value">{jobSummary.total}</div>
            </div>
            <div className="summary-card">
              <div className="summary-card-label">Open</div>
              <div className="summary-card-value clr-green">{jobSummary.open}</div>
            </div>
            <div className="summary-card">
              <div className="summary-card-label">Closed</div>
              <div className="summary-card-value clr-red">{jobSummary.closed}</div>
            </div>
          </div>
          <div className="section-toolbar">
            <label className="toolbar-search">
              <Search size={14} />
              <input
                placeholder="Search jobs…"
                value={toolbarSearch}
                onChange={(e) => setToolbarSearch(e.target.value)}
              />
            </label>
            <select className="toolbar-select" value={filterDept} onChange={(e) => setFilterDept(e.target.value)}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>{d.name}</option>
              ))}
            </select>
            <select className="toolbar-select" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['Open', 'Closed', 'Draft'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className="toolbar-select" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
              <option value="">All types</option>
              {['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <div className="toolbar-spacer" />
          </div>
        </>
      )}

      <div className="list-toolbar">
        <div className="list-count">
          <span className="status-live" />
          {loading ? 'Loading records…' : `${filteredItems.length} ${filteredItems.length === 1 ? 'record' : 'records'}`}
        </div>
        <button className="button button-quiet" onClick={reload}>Refresh</button>
      </div>

      {loading ? <LoadingState /> : error
        ? (user.role === 'candidate' && section === 'interviews' && error === 'Candidate profile not found'
          ? <CandidateProfileRequired />
          : <ErrorPanel message={error} retry={reload} />)
        : filteredItems.length
          ? (
            <DataTable
              section={section}
              items={filteredItems}
              user={user}
              onAction={(action, item) => {
                if (action === 'status') setModal({ type: 'status', item })
                else if (action === 'review') setModal({ type: 'review', item })
                else if (action === 'edit')   setModal({ type: 'edit', item })
                else handleRowAction(section, action, item, user, reload)
              }}
            />
          )
          : <EmptyState section={section} query={query} />
      }

      {modal && (
        <EntityModal
          section={section}
          mode={modal.type}
          item={modal.item}
          departments={departments}
          managers={managers}
          applications={applications}
          onClose={() => setModal(null)}
          onSubmit={async (payload) => {
            await submitModal(section, modal, payload)
            setModal(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

function createLabel(section) {
  return ({ jobs: 'Post a Job', departments: 'Add Department', interviews: 'Schedule Interview', leaves: 'Request Leave' })[section] || 'Add'
}
function queryMatches(item, query) {
  if (!query.trim()) return true
  return JSON.stringify(item).toLowerCase().includes(query.toLowerCase())
}

/* ============================================================
   DATA TABLE
   ============================================================ */
function DataTable({ section, items, user, onAction }) {
  const rows = items.map((item) => {
    if (section === 'jobs') return [
      <div className="primary-cell" key="pos">
        <b>{item.title}</b>
        <small>{relationName(item.department, ['name'])} · {item.location || 'Remote'}</small>
      </div>,
      item.employmentType || '—',
      dateLabel(item.applicationDeadline),
      item.vacancies ?? '—',
      <StatusPill key="status" value={item.status} />,
      user.role === 'candidate'
        ? (item.status === 'Open' ? <RowAction key="apply" onClick={() => onAction('apply', item)} label="Apply" /> : '—')
        : <RowAction key="edit" onClick={() => onAction('edit', item)} label="Edit" />,
    ]
    if (section === 'candidates') return [
      <div className="person-cell" key="cand">
        <div className="avatar avatar-table">{initials(item.user)}</div>
        <div className="primary-cell">
          <b>{relationName(item.user)}</b>
          <small>{item.user?.email || 'Candidate'}</small>
        </div>
      </div>,
      (item.skills || []).slice(0, 3).join(', ') || '—',
      item.experience?.length ? `${item.experience.length} role${item.experience.length === 1 ? '' : 's'}` : '—',
      dateLabel(item.createdAt),
    ]
    if (section === 'applications') return [
      <div className="primary-cell" key="appl">
        <b>{relationName(item.applicant)}</b>
        <small>{item.applicant?.email || ''}</small>
      </div>,
      relationName(item.job, ['title']),
      dateLabel(item.createdAt),
      <StatusPill key="status" value={item.status} />,
      user.role === 'candidate' && ['Withdrawn', 'Selected', 'Rejected'].includes(item.status) ? '—'
        : <RowAction key="act" onClick={() => onAction(user.role === 'candidate' ? 'withdraw' : 'status', item)} label={user.role === 'candidate' ? 'Withdraw' : 'Update status'} />,
    ]
    if (section === 'interviews') return [
      <div className="primary-cell" key="intv">
        <b>{user.role === 'candidate' ? 'Your interview' : 'Scheduled interview'}</b>
        <small>{relationName(item.job, ['title'])}</small>
      </div>,
      dateLabel(item.scheduledAt, true),
      item.mode || '—',
      <StatusPill key="status" value={item.status} />,
      user.role !== 'candidate' && item.status !== 'Cancelled'
        ? <RowAction key="act" onClick={() => onAction('cancel-interview', item)} label="Cancel" />
        : '—',
    ]
    if (section === 'departments') return [
      <div className="primary-cell" key="dept">
        <b>{item.name}</b>
        <small>{item.description || 'No description'}</small>
      </div>,
      relationName(item.manager),
      item.employeeCount ?? 0,
      <StatusPill key="status" value={item.status || 'Active'} />,
      ...(['super_admin', 'hr_manager'].includes(user.role) ? [
        <div className="row-actions" key="acts">
          <RowAction onClick={() => onAction('edit', item)} label="Edit" />
          {user.role === 'super_admin' && <RowAction onClick={() => onAction('delete-department', item)} label="Delete" />}
        </div>
      ] : []),
    ]
    if (section === 'employees') return [
      <div className="person-cell" key="emp">
        <div className="avatar avatar-table">{initials(item.user)}</div>
        <div className="primary-cell">
          <b>{relationName(item.user)}</b>
          <small>{item.employeeId}</small>
        </div>
      </div>,
      item.designation || '—',
      relationName(item.department, ['name']),
      <StatusPill key="status" value={item.employmentStatus} />,
    ]
    if (section === 'attendance') return [
      <div className="primary-cell" key="att">
        <b>{item.employee?.employeeId || 'Employee'}</b>
        <small>{item.employee?.designation || ''}</small>
      </div>,
      dateLabel(item.date),
      item.checkIn  ? dateLabel(item.checkIn, true)  : '—',
      item.checkOut ? dateLabel(item.checkOut, true) : '—',
      <StatusPill key="status" value={item.status} />,
    ]
    if (section === 'leaves') return [
      <div className="primary-cell" key="lv">
        <b>{item.employee?.employeeId || 'Employee'}</b>
        <small>{item.leaveType} leave · {item.leaveDays ?? 0} day(s)</small>
      </div>,
      `${dateLabel(item.startDate)} – ${dateLabel(item.endDate)}`,
      item.reason || '—',
      <StatusPill key="status" value={item.status} />,
      item.status === 'Pending' && ['super_admin', 'hr_manager', 'department_manager'].includes(user.role)
        ? <RowAction key="act" onClick={() => onAction('review', item)} label="Review" />
        : item.status === 'Pending' && user.role === 'employee'
          ? <RowAction key="act" onClick={() => onAction('cancel-leave', item)} label="Cancel" />
          : '—',
    ]
    if (section === 'notifications') return [
      <div className="primary-cell notification-title" key="notif">
        <b>{item.title}</b>
        <small>{item.message}</small>
      </div>,
      item.type || 'Info',
      dateLabel(item.createdAt, true),
      <StatusPill key="status" value={item.isRead ? 'Read' : 'Unread'} />,
      !item.isRead ? <RowAction key="act" onClick={() => onAction('read', item)} label="Mark read" /> : '—',
    ]
    return []
  })

  const headers = {
    jobs:          user.role === 'candidate'
                     ? ['Position', 'Type', 'Deadline', 'Openings', 'Status', 'Action']
                     : ['Position', 'Type', 'Deadline', 'Openings', 'Status', 'Action'],
    candidates:    ['Candidate', 'Skills', 'Experience', 'Added'],
    applications:  ['Candidate', 'Position', 'Applied', 'Status', 'Action'],
    interviews:    ['Interview', 'Date & Time', 'Format', 'Status', 'Action'],
    departments:   ['Department', 'Manager', 'Employees', 'Status', ...(['super_admin', 'hr_manager'].includes(user.role) ? ['Action'] : [])],
    employees:     ['Employee', 'Designation', 'Department', 'Status'],
    attendance:    ['Employee', 'Date', 'Check In', 'Check Out', 'Status'],
    leaves:        ['Employee / Request', 'Dates', 'Reason', 'Status', 'Action'],
    notifications: ['Notification', 'Type', 'Received', 'Status', 'Action'],
  }[section]

  return (
    <div className="table-card">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={item._id || i}>
                {rows[i].map((cell, ci) => <td key={ci}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function RowAction({ onClick, label }) {
  return (
    <button className="row-action" onClick={onClick}>
      {label}<ArrowRight size={12} />
    </button>
  )
}

function StatusPill({ value }) {
  const normalized = String(value || 'Unknown').toLowerCase().replace(/[\s_-]/g, '')
  return <span className={`status-pill status-${normalized}`}>{value || 'Unknown'}</span>
}

/* ============================================================
   DASHBOARD — Interview rows
   ============================================================ */
function InterviewRows({ interviews }) {
  if (!interviews.length) {
    return (
      <div className="inline-empty">
        <CalendarDays size={17} />
        <span>No upcoming interviews scheduled.</span>
      </div>
    )
  }
  return (
    <div className="interview-list">
      {interviews.slice(0, 5).map((iv) => (
        <div className="interview-row" key={iv._id}>
          <div className="interview-date">
            <b>{new Date(iv.scheduledAt).getDate()}</b>
            <small>{new Date(iv.scheduledAt).toLocaleString('en', { month: 'short' })}</small>
          </div>
          <div className="primary-cell" style={{ flex: 1 }}>
            <b>Candidate</b>
            <small>{relationName(iv.job, ['title'])} · {iv.mode}</small>
          </div>
          <span className="interview-time">
            {new Date(iv.scheduledAt).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}
          </span>
          <StatusPill value={iv.status} />
        </div>
      ))}
    </div>
  )
}

/* ============================================================
   CANDIDATE PROFILE PAGE
   ============================================================ */
function CandidateProfilePage({ profile, onSave }) {
  const [saving, setSaving] = useState(false)
  const { register, handleSubmit, reset, formState: { errors } } = useForm({
    resolver: zodResolver(z.object({
      phone: z.string().max(20, 'Phone number is too long').optional(),
      address: z.string().max(300, 'Address is too long').optional(),
      resumeUrl: z.union([z.literal(''), z.string().url('Enter a valid URL')]).optional(),
      portfolioUrl: z.union([z.literal(''), z.string().url('Enter a valid URL')]).optional(),
      skills: z.string().optional(),
    })),
    defaultValues: { phone: '', address: '', resumeUrl: '', portfolioUrl: '', skills: '' },
  })

  useEffect(() => {
    if (profile) reset({ ...profile, skills: (profile.skills || []).join(', ') })
  }, [profile, reset])

  const submit = async (values) => {
    setSaving(true)
    try {
      await onSave({
        ...values,
        skills: values.skills ? values.skills.split(',').map((s) => s.trim()).filter(Boolean) : [],
        resumeUrl: values.resumeUrl || undefined,
        portfolioUrl: values.portfolioUrl || undefined,
      })
    } catch (error) { toast.error(getApiError(error)) }
    finally { setSaving(false) }
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR ACCOUNT</p>
          <h1>Candidate Profile</h1>
          <p className="page-subtitle">Keep your details current to make applying easier.</p>
        </div>
      </div>
      <section className="panel profile-panel">
        <div className="panel-heading">
          <div>
            <h2>Profile details</h2>
            <p>Your candidate information is shared with hiring teams when you apply.</p>
          </div>
        </div>
        <form className="form-stack" onSubmit={handleSubmit(submit)}>
          <div className="form-grid">
            <FormField label="Phone" error={errors.phone?.message}>
              <input {...register('phone')} placeholder="+1 555 0100" />
            </FormField>
            <FormField label="Skills" hint="Separate skills with commas">
              <input {...register('skills')} placeholder="Product design, Figma, research" />
            </FormField>
          </div>
          <FormField label="Address" error={errors.address?.message}>
            <textarea rows="3" {...register('address')} />
          </FormField>
          <div className="form-grid">
            <FormField label="Resume URL" error={errors.resumeUrl?.message}>
              <input type="url" {...register('resumeUrl')} placeholder="https://" />
            </FormField>
            <FormField label="Portfolio URL" error={errors.portfolioUrl?.message}>
              <input type="url" {...register('portfolioUrl')} placeholder="https://" />
            </FormField>
          </div>
          <div className="modal-actions">
            <span className="muted form-footnote">Changes are saved to your candidate profile.</span>
            <button className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

/* ============================================================
   SETTINGS PAGE
   ============================================================ */
function SettingsPage() {
  const [saving, setSaving] = useState(false)
  const { register, handleSubmit, reset, formState: { errors } } = useForm({
    resolver: zodResolver(
      z.object({
        currentPassword: z.string().min(1, 'Enter your current password'),
        newPassword: z.string().min(8, 'Use at least 8 characters').max(72, 'Password must be 72 characters or fewer'),
      }).refine((v) => v.currentPassword !== v.newPassword, {
        message: 'Choose a password different from your current one',
        path: ['newPassword'],
      })
    ),
    defaultValues: { currentPassword: '', newPassword: '' },
  })

  const submit = async (values) => {
    setSaving(true)
    try {
      await api.patch('/auth/change-password', values)
      toast.success('Password changed successfully')
      reset()
    } catch (error) { toast.error(getApiError(error)) }
    finally { setSaving(false) }
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR ACCOUNT</p>
          <h1>Settings</h1>
          <p className="page-subtitle">Manage the security settings for your account.</p>
        </div>
      </div>
      <section className="panel profile-panel">
        <div className="panel-heading">
          <div>
            <h2>Change password</h2>
            <p>Use a unique password with at least 8 characters.</p>
          </div>
        </div>
        <form className="form-stack settings-form" onSubmit={handleSubmit(submit)}>
          <FormField label="Current password" error={errors.currentPassword?.message}>
            <input type="password" autoComplete="current-password" {...register('currentPassword')} />
          </FormField>
          <FormField label="New password" error={errors.newPassword?.message}>
            <input type="password" autoComplete="new-password" {...register('newPassword')} />
          </FormField>
          <div className="modal-actions">
            <button className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Update Password'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

/* ============================================================
   ENTITY MODAL
   ============================================================ */
const formFields = {
  jobs: [
    { name: 'title',               label: 'Job title',          required: true },
    { name: 'department',          label: 'Department',          required: true, type: 'select', optionsFrom: 'departments' },
    { name: 'location',            label: 'Location',            required: true },
    { name: 'employmentType',      label: 'Employment type',     required: true, type: 'select', options: ['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary'] },
    { name: 'experienceRequired',  label: 'Years of experience', type: 'number' },
    { name: 'vacancies',           label: 'Openings',            type: 'number', required: true },
    { name: 'applicationDeadline', label: 'Application deadline', type: 'date', required: true },
    { name: 'status',              label: 'Status',              type: 'select', options: ['Open', 'Draft', 'Closed'] },
    { name: 'description',         label: 'Description',         type: 'textarea', required: true, full: true },
    { name: 'requiredSkills',      label: 'Skills',              hint: 'Separate skills with commas', full: true },
  ],
  departments: [
    { name: 'name',        label: 'Department name', required: true },
    { name: 'description', label: 'Description',     type: 'textarea', full: true },
    { name: 'manager',     label: 'Department Manager', type: 'select', optionsFrom: 'managers' },
    { name: 'status',      label: 'Status', type: 'select', options: ['Active', 'Inactive'] },
  ],
  leaves: [
    { name: 'leaveType', label: 'Leave type',  type: 'select', required: true, options: ['Casual', 'Sick', 'Earned', 'Maternity', 'Paternity', 'Unpaid'] },
    { name: 'startDate', label: 'Start date',  type: 'date',   required: true },
    { name: 'endDate',   label: 'End date',    type: 'date',   required: true },
    { name: 'reason',    label: 'Reason',      type: 'textarea', required: true, full: true },
  ],
  interviews: [
    { name: 'application',    label: 'Application',      required: true, type: 'select', optionsFrom: 'applications' },
    { name: 'scheduledAt',    label: 'Date and time',    type: 'datetime-local', required: true },
    { name: 'durationMinutes', label: 'Duration (min)',  type: 'number' },
    { name: 'mode',           label: 'Format',           type: 'select', required: true, options: ['Video', 'In-person', 'Phone'] },
    { name: 'meetingLink',    label: 'Meeting link',     type: 'url' },
    { name: 'location',       label: 'Location' },
  ],
  status: [
    { name: 'status', label: 'Application status', type: 'select', required: true, options: ['Applied', 'Under Review', 'Shortlisted', 'Rejected', 'Selected'] },
    { name: 'notes',  label: 'Notes',              type: 'textarea' },
  ],
  review: [
    { name: 'status',        label: 'Decision', type: 'select', required: true, options: ['Approved', 'Rejected'] },
    { name: 'reviewComment', label: 'Comment',  type: 'textarea' },
  ],
}

function EntityModal({ section, mode, item, departments, managers, applications, onClose, onSubmit }) {
  const fields = mode === 'create' || mode === 'edit' ? formFields[section] : formFields[mode]
  const title = mode === 'create'
    ? createLabel(section)
    : mode === 'edit'       ? `Edit ${section === 'jobs' ? 'Job' : 'Department'}`
    : mode === 'status' ? 'Update Application'
    : 'Review Leave Request'

  const shape = Object.fromEntries(
    (fields || []).map((field) => [
      field.name,
      field.required ? z.string().min(1, `${field.label} is required`) : z.string().optional(),
    ])
  )

  const defaultVals = mode === 'status'
    ? { status: item.status, notes: item.notes || '' }
    : mode === 'review'
      ? { status: 'Approved', reviewComment: '' }
      : mode === 'edit'
        ? {
          ...item,
          department: item.department?._id || item.department || '',
          manager: item.manager?._id || item.manager || '',
          status: item.status || 'Active',
          applicationDeadline: item.applicationDeadline
            ? new Date(item.applicationDeadline).toISOString().slice(0, 10) : '',
          requiredSkills: (item.requiredSkills || []).join(', '),
        }
        : {
          employmentType: 'Full-time',
          status: section === 'departments' ? 'Active' : 'Open',
          manager: '',
          vacancies: '1',
          experienceRequired: '0',
          durationMinutes: '60',
          mode: 'Video',
        }

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object(shape)),
    defaultValues: defaultVals,
  })

  const submit = async (values) => {
    try { await onSubmit(values) } catch (error) { toast.error(getApiError(error)) }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">NORTHSTAR WORKSPACE</p>
            <h2 id="modal-title">{title}</h2>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <form className="form-stack" onSubmit={handleSubmit(submit)}>
          <div className="form-grid modal-form-grid">
            {(fields || []).map((field) => (
              <FormField key={field.name} label={field.label} hint={field.hint} error={errors[field.name]?.message}>
                {field.type === 'textarea' ? (
                  <textarea rows="4" {...register(field.name)} />
                ) : field.type === 'select' ? (
                  <select {...register(field.name)}>
                    {field.name === 'manager'
                      ? <option value="">Unassigned</option>
                      : <option value="" disabled>Select {field.label.toLowerCase()}</option>}
                    {(field.options || (
                      field.optionsFrom === 'departments'
                        ? departments.map((d) => ({ value: d._id, label: d.name }))
                        : field.optionsFrom === 'managers'
                          ? managers.map((manager) => {
                            const assignedElsewhere = manager.assignedDepartment
                              && manager.assignedDepartment._id !== item?._id
                            const name = `${manager.firstName} ${manager.lastName}`.trim()
                            return {
                              value: manager._id,
                              label: `${name} (${manager.email})${assignedElsewhere ? ` — assigned to ${manager.assignedDepartment.name}` : ''}`,
                              disabled: Boolean(assignedElsewhere),
                            }
                          })
                        : applications.map((a) => ({
                          value: a._id,
                          label: `${relationName(a.job, ['title'])} — ${relationName(a.candidate?.user || a.applicant)}`,
                        }))
                    )).map((opt) =>
                      typeof opt === 'string'
                        ? <option value={opt} key={opt}>{opt}</option>
                        : <option value={opt.value} key={opt.value} disabled={opt.disabled}>{opt.label}</option>
                    )}
                  </select>
                ) : (
                  <input type={field.type || 'text'} {...register(field.name)} />
                )}
              </FormField>
            ))}
          </div>
          {(section === 'jobs' || section === 'interviews') && (
            <p className="form-footnote">Only fields supported by the connected API are included.</p>
          )}
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button className="button button-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : mode === 'create' ? 'Create' : 'Save Changes'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

/* ============================================================
   SUBMIT HELPERS
   ============================================================ */
async function submitModal(section, modal, values) {
  const payload = { ...values }
  if (section === 'jobs') {
    payload.experienceRequired = Number(payload.experienceRequired || 0)
    payload.vacancies          = Number(payload.vacancies || 1)
    payload.requiredSkills     = payload.requiredSkills
      ? payload.requiredSkills.split(',').map((s) => s.trim()).filter(Boolean)
      : []
  }
  if (section === 'interviews') payload.durationMinutes = Number(payload.durationMinutes || 60)

  if (modal.type === 'edit') {
    await api.patch(`/${section}/${modal.item._id}`, payload)
    toast.success(`${section === 'jobs' ? 'Job' : 'Department'} updated`)
    return
  }
  if (modal.type === 'create') {
    await api.post(section === 'leaves' ? '/leaves' : `/${section}`, payload)
    toast.success(`${section === 'jobs' ? 'Job' : section === 'departments' ? 'Department' : section === 'leaves' ? 'Leave request' : 'Interview'} created`)
    return
  }
  if (modal.type === 'status') {
    await api.patch(`/applications/${modal.item._id}/status`, values)
    toast.success('Application status updated')
  }
  if (modal.type === 'review') {
    await api.patch(`/leaves/${modal.item._id}/review`, values)
    toast.success(`Leave request ${values.status.toLowerCase()}`)
  }
}

async function doAction(url, method, payload, reload) {
  try {
    await api({ url, method, data: payload })
    toast.success('Attendance updated')
    reload()
  } catch (error) { toast.error(getApiError(error)) }
}

async function handleRowAction(section, action, item, user, reload) {
  const ask = action.includes('delete') || action.includes('cancel')
  if (ask && !window.confirm(`Are you sure you want to ${action.replace('-', ' ')} this record?`)) return
  try {
    if (action === 'apply') {
      await api.post(`/applications/jobs/${item._id}`, {})
      toast.success('Application submitted')
    } else if (action === 'withdraw') {
      await api.patch(`/applications/${item._id}/withdraw`)
      toast.success('Application withdrawn')
    } else if (action === 'cancel-interview') {
      await api.patch(`/interviews/${item._id}/cancel`)
      toast.success('Interview cancelled')
    } else if (action === 'cancel-leave') {
      await api.patch(`/leaves/${item._id}/cancel`)
      toast.success('Leave request cancelled')
    } else if (action === 'delete-department') {
      if (user.role !== 'super_admin') return toast.error('Only a super admin can delete departments.')
      await api.delete(`/departments/${item._id}`)
      toast.success('Department deleted')
    } else if (action === 'read') {
      await api.patch(`/notifications/${item._id}/read`)
      toast.success('Notification marked as read')
    } else if (action === 'delete-job') {
      if (!['super_admin', 'hr_manager'].includes(user.role)) return toast.error('Your role cannot delete jobs.')
      await api.delete(`/jobs/${item._id}`)
      toast.success('Job deleted')
    } else {
      toast.error('This action is not available for your role.')
      return
    }
    reload()
  } catch (error) { toast.error(getApiError(error)) }
}

/* ============================================================
   SHARED UI COMPONENTS
   ============================================================ */
function EmptyState({ section, query }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Search size={20} /></div>
      <h2>{query ? 'No matching records' : `No ${section === 'leaves' ? 'leave requests' : section} yet`}</h2>
      <p>{query ? 'Try another search term or clear your search.' : 'Records will appear here once they are added to your workspace.'}</p>
    </div>
  )
}
function ChartLoading() {
  return <div className="empty-chart"><div className="spinner" /><span>Loading chart…</span></div>
}
function LoadingState() {
  return <div className="loading-panel"><div className="spinner" /><span>Loading workspace data…</span></div>
}
function ErrorBanner({ message }) {
  return <div className="error-banner"><span>{message}</span></div>
}
function ErrorPanel({ message, retry }) {
  return (
    <div className="empty-state error-state">
      <div className="empty-icon"><CircleHelp size={20} /></div>
      <h2>Couldn&apos;t load this section</h2>
      <p>{message}</p>
      <button className="button button-secondary" onClick={retry}>Try again</button>
    </div>
  )
}
function CandidateProfileRequired() {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Users size={20} /></div>
      <h2>Complete your candidate profile</h2>
      <p>The API has no candidate profile linked to this account yet. Save your profile before viewing candidate interviews.</p>
      <NavLink className="button button-primary" to="/app/candidate-profile">
        Complete profile <ArrowRight size={14} />
      </NavLink>
    </div>
  )
}

export default App
