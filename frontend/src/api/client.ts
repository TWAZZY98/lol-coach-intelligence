import type { components } from './types.gen'

export type Schemas = components['schemas']

const BASE = '/api/v1'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

type Query = Record<string, string | number | boolean | string[] | null | undefined>

function withQuery(path: string, query?: Query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value == null || value === '') continue
    for (const v of Array.isArray(value) ? value : [value]) params.append(key, String(v))
  }
  const text = params.toString()
  return BASE + path + (text ? `?${text}` : '')
}

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  let response: Response
  try {
    response = await fetch(withQuery(path, query), {
      method,
      headers: body === undefined || body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check that the API is running.')
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    // DomainError -> {code, message}; FastAPI validation -> {detail: [{msg}]}
    const detail = Array.isArray(data?.detail) ? data.detail[0]?.msg : undefined
    throw new ApiError(response.status, data?.code ?? 'ERROR', data?.message ?? detail ?? `Request failed (${response.status}).`)
  }
  return data as T
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: (path: string) => request<void>('DELETE', path),
}
