export class ApiError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;
  requestId: string;

  constructor(
    message: string,
    code = 'api_error',
    status = 500,
    details: Record<string, unknown> = {},
    requestId = '',
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

const DEFAULT_PRODUCTION_API_ORIGIN = 'https://docrift-api-jy6v.onrender.com';

function sanitizeOrigin(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return '';
  return trimmed;
}

const configuredBase = sanitizeOrigin(import.meta.env.VITE_API_BASE_URL);
const configuredOrigin = sanitizeOrigin(import.meta.env.VITE_API_ORIGIN);

if (import.meta.env.PROD && !configuredBase && !configuredOrigin) {
  console.warn(
    `[Docrift] VITE_API_ORIGIN is not configured; falling back to ${DEFAULT_PRODUCTION_API_ORIGIN}`,
  );
}

export const API_BASE_URL =
  configuredBase ||
  (import.meta.env.PROD ? configuredOrigin || DEFAULT_PRODUCTION_API_ORIGIN : '');

let cachedCsrfToken = '';
let pendingCsrfFetch: Promise<string> | null = null;

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^(?:https?:|blob:|data:)/i.test(path)) return path;
  if (API_BASE_URL && path.startsWith('/api')) {
    return `${API_BASE_URL}${path}`;
  }
  return path;
}

function getCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=')[1] ?? '') : '';
}

function captureCsrfFromHeaders(headers: Headers | null | undefined): void {
  const headerToken = headers?.get?.('X-CSRFToken') || '';
  if (headerToken) {
    cachedCsrfToken = headerToken;
  }
}

export async function ensureCsrfToken(): Promise<string> {
  const cookieToken = getCookie('csrftoken');
  if (cookieToken) {
    cachedCsrfToken = cookieToken;
    return cookieToken;
  }
  if (cachedCsrfToken) return cachedCsrfToken;
  if (typeof fetch === 'undefined') return '';
  if (pendingCsrfFetch) return pendingCsrfFetch;

  pendingCsrfFetch = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/auth/csrf/'), {
        method: 'GET',
        credentials: 'include',
      });
      captureCsrfFromHeaders(res.headers);
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { csrfToken?: string } | null;
        if (body?.csrfToken) {
          cachedCsrfToken = body.csrfToken;
        }
      }
      return cachedCsrfToken;
    } catch {
      return '';
    } finally {
      pendingCsrfFetch = null;
    }
  })();

  return pendingCsrfFetch;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = new Headers(options.headers || {});

  if (isMutating) {
    const csrf = await ensureCsrfToken();
    if (csrf) {
      headers.set('X-CSRFToken', csrf);
    }
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(resolveApiUrl(path), {
    ...options,
    headers,
    credentials: 'include',
  });
  captureCsrfFromHeaders(response.headers);

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    throw new ApiError(
      data?.message || 'Request could not be completed. Please try again.',
      data?.code || 'request_failed',
      response.status,
      data?.details || {},
      data?.request_id || '',
    );
  }

  return data as T;
}

export function extractFilenameFromDisposition(
  headerValue: string | null | undefined,
  fallback: string,
): string {
  if (!headerValue) return fallback;
  const utfMatch = headerValue.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(utfMatch[1].trim().replace(/^["']|["']$/g, ''));
      if (decoded) return decoded;
    } catch {
      // fall back below
    }
  }
  const plainMatch = headerValue.match(/filename="?([^";]+)"?/i);
  if (plainMatch?.[1]?.trim()) {
    return plainMatch[1].trim();
  }
  return fallback;
}

export async function apiDownloadBlob(
  path: string,
  fallbackFilename: string,
): Promise<{ filename: string; size: number }> {
  const response = await fetch(resolveApiUrl(path), {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept:
        'application/pdf, application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/octet-stream, application/json',
    },
  });
  captureCsrfFromHeaders(response.headers);

  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : null;
    const code = (typeof data?.code === 'string' && data.code) || 'download_failed';
    let message =
      (typeof data?.message === 'string' && data.message) ||
      'Export download could not be completed. Please try again.';

    if (response.status === 401 || code === 'not_authenticated') {
      message =
        'Your session is missing or expired. Please sign in again and retry the download.';
    } else if (response.status === 403 && code !== 'not_authenticated') {
      message =
        (typeof data?.message === 'string' && data.message) ||
        'You do not have permission to download this exported file.';
    } else if (response.status === 404) {
      message =
        (typeof data?.message === 'string' && data.message) ||
        'This exported file was not found. Please export the document again.';
    }

    throw new ApiError(
      message,
      code,
      response.status,
      (typeof data?.details === 'object' && data.details !== null
        ? (data.details as Record<string, unknown>)
        : {}) || {},
      (typeof data?.request_id === 'string' && data.request_id) || '',
    );
  }

  const blob = await response.blob();
  if (!blob || blob.size === 0) {
    throw new ApiError(
      'Downloaded export file was empty. Please export the document again.',
      'empty_download',
      502,
    );
  }

  const filename = extractFilenameFromDisposition(
    response.headers.get('Content-Disposition'),
    fallbackFilename,
  );
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return { filename, size: blob.size };
}

export async function apiUploadWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress?: (pct: number) => void,
): Promise<T> {
  if (typeof XMLHttpRequest === 'undefined') {
    onProgress?.(100);
    return apiRequest<T>(path, { method: 'POST', body: formData });
  }

  const csrf = await ensureCsrfToken();

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', resolveApiUrl(path), true);
    xhr.withCredentials = true;

    if (csrf) {
      xhr.setRequestHeader('X-CSRFToken', csrf);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      const respCsrf = xhr.getResponseHeader?.('X-CSRFToken');
      if (respCsrf) cachedCsrfToken = respCsrf;

      let data: Record<string, unknown> | null = null;
      try {
        if (xhr.responseText) {
          data = JSON.parse(xhr.responseText) as Record<string, unknown>;
        }
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(data as T);
        return;
      }

      reject(
        new ApiError(
          (typeof data?.message === 'string' && data.message) ||
            'Upload could not be completed. Please try again.',
          (typeof data?.code === 'string' && data.code) || 'upload_failed',
          xhr.status || 500,
          (typeof data?.details === 'object' && data.details !== null
            ? (data.details as Record<string, unknown>)
            : {}) || {},
          (typeof data?.request_id === 'string' && data.request_id) || '',
        ),
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          'Network error while uploading document. Check your connection and try again.',
          'network_error',
          0,
        ),
      );
    };

    xhr.onabort = () => {
      reject(new ApiError('Upload was cancelled.', 'upload_aborted', 0));
    };

    xhr.send(formData);
  });
}
