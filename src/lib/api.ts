export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

export const UNAUTHORIZED_EVENT = 'steal:unauthorized';

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }

  let response: Response;
  try {
    response = await fetch(path, { ...options, method, headers, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'Не удалось связаться с сервером. Проверьте подключение к интернету.');
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; fields?: Record<string, string> };
    const message =
      payload.error ||
      (response.status === 413
        ? 'Файл слишком большой.'
        : 'Не удалось выполнить запрос. Попробуйте ещё раз.');
    if (response.status === 401 && path.startsWith('/api/admin')) {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    }
    throw new ApiError(response.status, message, payload.fields);
  }

  return data as T;
}
