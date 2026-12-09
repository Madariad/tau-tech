export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

let onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(method, url, body = null, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  let payload = body;

  if (body instanceof ArrayBuffer || body instanceof Uint8Array || body instanceof Blob) {
    headers['Content-Type'] = 'application/octet-stream';
  } else if (body !== null && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(url, {
    method,
    headers,
    credentials: 'same-origin',
    body: payload,
  });

  if (res.status === 401 && onUnauthorized && !opts.skipAuthRedirect) {
    onUnauthorized();
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || `Ошибка ${res.status}`;
      const code = data?.error?.code || 'ERROR';
      throw new ApiError(msg, code, res.status);
    }
    return data;
  }
  if (!res.ok) {
    throw new ApiError(`Ошибка сервера (${res.status})`, 'HTTP_ERROR', res.status);
  }
  return res;
}

export const api = {
  get: (url, opts) => request('GET', url, null, opts),
  post: (url, body, opts) => request('POST', url, body ?? {}, opts),
  put: (url, body, opts) => request('PUT', url, body ?? {}, opts),
  del: (url, opts) => request('DELETE', url, null, opts),
  upload: (url, buf, opts) => request('POST', url, buf, opts),
};
