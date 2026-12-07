export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
}

export const statuses = {
  draft: "Черновик",
  active: "В работе",
  completed: "Завершён",
  archived: "В архиве",
};

export const priorities = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
};

export interface ProjectFields {
  name: string;
  code: string;
  description: string | null;
  status: keyof typeof statuses;
  priority: keyof typeof priorities;
  start_date: string | null;
  due_date: string | null;
  budget: string | null;
  currency: string;
  client_name: string | null;
  repository_url: string | null;
}

export interface Project extends ProjectFields {
  id: string;
  role: "owner" | "member";
  created_at: string;
  updated_at: string;
}

export interface ProjectFile {
  id: string;
  kind: "official" | "attachment";
  filename: string;
  size_bytes: number;
  created_at: string;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const errorMessages: Record<string, string> = {
  "Invalid email or password": "Неверная почта или пароль.",
  "Email is already registered": "Эта почта уже зарегистрирована.",
  "Project code is already in use": "Проект с таким кодом уже существует.",
  "Project not found": "Проект недоступен или уже удалён.",
  "File not found": "Файл недоступен или был удалён.",
  "A PDF file is required": "Выберите PDF-файл.",
  "PDF storage unavailable": "Хранилище файлов недоступно. Попробуйте ещё раз.",
  "Request body is too large": "Данные превышают допустимый размер.",
  "Invalid request": "Проверьте данные в форме.",
  "due_date must be on or after start_date": "Срок не может быть раньше даты начала.",
  "Invalid or expired token": "Срок сеанса истёк. Войдите снова.",
  "Internal server error": "Произошла ошибка на сервере. Попробуйте ещё раз.",
};

interface RequestOptions {
  method?: string;
  body?: unknown;
  pdf?: File;
  responseFormat?: "blob";
  token?: string;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method, body, pdf, responseFormat, token, signal } = options;
  const headers = new Headers({ Accept: responseFormat === "blob" ? "application/pdf" : "application/json" });
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (pdf) headers.set("Content-Type", "application/pdf");
  else if (body !== undefined) headers.set("Content-Type", "application/json");

  const response = await fetch(`/api${path}`, {
    method, headers, signal, body: pdf ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  if (!response.ok) {
    if (pdf && response.status === 413) throw new ApiError(413, "Размер PDF не должен превышать 20 МБ.");
    const data = await response.json().catch(() => null);
    const message = data?.error;
    throw new ApiError(response.status,
      (typeof message === "string" && Object.hasOwn(errorMessages, message) ? errorMessages[message] : undefined)
      ?? "Не удалось выполнить запрос. Проверьте подключение к API.");
  }
  if (response.status === 204) return undefined as T;
  if (responseFormat === "blob") return response.blob() as Promise<T>;
  return response.json();
}

export function describeError(error: unknown) {
  return error instanceof ApiError ? error.message : "Не удалось связаться с API. Попробуйте ещё раз.";
}

export const auth = {
  signIn: (email: string, password: string) =>
    request<{ user: User; token: string }>("/auth/login", { method: "POST", body: { email, password } }),
  register: (name: string, email: string, password: string) =>
    request<{ user: User; token: string }>("/auth/register", { method: "POST", body: { name, email, password } }),
  me: (token: string, signal: AbortSignal) => request<{ user: User }>("/auth/me", { token, signal }),
};

export function projectApi(token: string, onExpired: () => void) {
  async function authorized<T>(path: string, options: Omit<RequestOptions, "token"> = {}) {
    try {
      return await request<T>(path, { ...options, token });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExpired();
      throw error;
    }
  }

  return {
    list: (signal: AbortSignal) => authorized<{ projects: Project[] }>("/projects", { signal }),
    get: (id: string, signal: AbortSignal) => authorized<{ project: Project }>(`/projects/${id}`, { signal }),
    create: (body: ProjectFields) => authorized<{ project: Project }>("/projects", { method: "POST", body }),
    update: (id: string, body: Partial<ProjectFields>) =>
      authorized<{ project: Project }>(`/projects/${id}`, { method: "PATCH", body }),
    remove: (id: string) => authorized<void>(`/projects/${id}`, { method: "DELETE" }),
    files: (id: string, signal: AbortSignal) =>
      authorized<{ files: ProjectFile[] }>(`/projects/${id}/files`, { signal }),
    uploadPDF: (id: string, kind: ProjectFile["kind"], pdf: File) => {
      const official = kind === "official";
      const path = official ? "official" : "attachments";
      const query = new URLSearchParams({ filename: pdf.name });
      return authorized<{ file: ProjectFile }>(`/projects/${id}/files/${path}?${query}`, {
        method: official ? "PUT" : "POST", pdf,
      });
    },
    downloadPDF: (id: string, fileId: string) =>
      authorized<Blob>(`/projects/${id}/files/${fileId}`, { responseFormat: "blob" }),
    removePDF: (id: string, fileId: string) =>
      authorized<void>(`/projects/${id}/files/${fileId}`, { method: "DELETE" }),
  };
}
