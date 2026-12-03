import axios from 'axios'

const pendingGetRequests = new Map()

const rawApiUrl = (import.meta.env.VITE_API_URL || '/api').trim().replace(/\/+$/, '')
const apiBaseUrl =
  rawApiUrl.startsWith('http') && !rawApiUrl.endsWith('/api')
    ? `${rawApiUrl}/api`
    : rawApiUrl

const api = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true,
  timeout: 15000,
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('rwm_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

export function apiGet(url, config = {}) {
  const paramsKey = JSON.stringify(
    Object.entries(config.params || {}).sort(([first], [second]) => first.localeCompare(second)),
  )
  const key = `${url}:${paramsKey}`
  const pendingRequest = pendingGetRequests.get(key)
  if (pendingRequest) return pendingRequest

  const request = api.get(url, config).finally(() => pendingGetRequests.delete(key))
  pendingGetRequests.set(key, request)
  return request
}

export function getApiError(error) {
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return 'The API did not respond in time. Check that the backend and database are available, then try again.'
  }

  if (!error.response) {
    return 'Cannot reach the API. Check that the backend is running and that its CORS origin matches this page.'
  }

  if (error.response.status === 429) {
    const retryAfter = Number(error.response.headers?.['retry-after'])
    return retryAfter > 0
      ? `Too many requests. Please wait ${retryAfter} seconds before trying again.`
      : 'Too many requests. Please wait a moment before trying again.'
  }

  if (error.response.status >= 500) {
    return 'The server could not complete this request. Please try again later.'
  }

  return error.response.data?.message || 'Something went wrong'
}

export default api
