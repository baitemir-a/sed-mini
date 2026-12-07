import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ExternalLink, Pencil, Trash2, X } from "lucide-react";
import { ApiError, describeError, priorities, statuses } from "./api";
import type { Project, ProjectFields, projectApi } from "./api";
import { ProjectFiles } from "./ProjectFiles";
import { formatDate, Status } from "./ProjectDisplay";

export function ProjectDialog({ id, api, onClose, onSave, onDelete, onMissing }: {
  id?: string;
  api: ReturnType<typeof projectApi>;
  onClose: () => void;
  onSave: (project: Project) => void;
  onDelete: (id: string) => void;
  onMissing: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [project, setProject] = useState<Project | null>(null);
  const [mode, setMode] = useState<"details" | "edit" | "delete">(id ? "details" : "edit");
  const [readError, setReadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    api.get(id, controller.signal).then(({ project }) => setProject(project)).catch((error: unknown) => {
      if (!controller.signal.aborted) setReadError(describeError(error));
    });
    return () => controller.abort();
  }, [api, id, attempt]);

  function changeMode(next: typeof mode) {
    setError("");
    setMode(next);
  }

  async function mutate(operation: () => Promise<void>) {
    if (pending) return;
    setError("");
    setPending(true);
    try {
      await operation();
    } catch (error) {
      if (id && error instanceof ApiError && error.status === 404) {
        onMissing(id);
        setProject(null);
        setReadError(describeError(error));
        setMode("details");
      } else {
        setError(describeError(error));
      }
    } finally {
      setPending(false);
    }
  }

  const title = mode === "delete" ? "Удалить проект?" : mode === "edit"
    ? (id ? "Редактирование проекта" : "Новый проект") : project?.name ?? "Проект";

  return (
    <dialog ref={dialog} aria-labelledby={titleId} className="project-dialog" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <header className="dialog-header">
        <div>
          {mode === "details" && project && <span className="project-code">{project.code}</span>}
          <h2 id={titleId}>{title}</h2>
        </div>
        <button className="icon-button" type="button" aria-label="Закрыть" disabled={pending} onClick={onClose}><X size={21} /></button>
      </header>
      {error && <p className="alert dialog-alert" role="alert">{error}</p>}

      {mode === "edit" && <ProjectForm project={project} pending={pending}
        onCancel={id ? () => changeMode("details") : onClose}
        onSubmit={(fields) => void mutate(async () => {
          if (!project) {
            onSave((await api.create(fields)).project);
            return;
          }
          const changes: Partial<ProjectFields> = {};
          for (const key of Object.keys(fields) as (keyof ProjectFields)[]) {
            if (fields[key] !== project[key]) Object.assign(changes, { [key]: fields[key] });
          }
          if (!Object.keys(changes).length) {
            changeMode("details");
            return;
          }
          onSave((await api.update(project.id, changes)).project);
        })}
      />}

      {mode === "details" && (readError ? (
        <div className="dialog-body">
          <p className="alert" role="alert">{readError}</p>
          <button className="button secondary" onClick={() => {
            setReadError("");
            setAttempt((value) => value + 1);
          }}>Повторить</button>
        </div>
      ) : project ? <>
        <ProjectDetails project={project} />
        <ProjectFiles project={project} api={api} />
        <footer className="dialog-actions">
          {project.role === "owner" ? <>
            <button className="button danger-outline" onClick={() => changeMode("delete")}><Trash2 size={17} />Удалить</button>
            <button className="button" onClick={() => changeMode("edit")}><Pencil size={17} />Редактировать</button>
          </> : <button className="button secondary" onClick={onClose}>Закрыть</button>}
        </footer>
      </> : <p className="dialog-body muted" role="status">Загружаем проект…</p>)}

      {mode === "delete" && project && <>
        <div className="dialog-body"><p>Проект «{project.name}» будет удалён вместе с файлами. Это действие нельзя отменить.</p></div>
        <footer className="dialog-actions">
          <button className="button secondary" disabled={pending} onClick={() => changeMode("details")}>Отмена</button>
          <button className="button danger" disabled={pending} onClick={() => void mutate(async () => {
            await api.remove(project.id);
            onDelete(project.id);
          })}>{pending ? "Удаляем…" : "Удалить проект"}</button>
        </footer>
      </>}
    </dialog>
  );
}

function repositoryLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function ProjectDetails({ project }: { project: Project }) {
  const repository = repositoryLink(project.repository_url);
  return (
    <div className="dialog-body">
      {project.description && <p className="project-description">{project.description}</p>}
      <dl className="detail-grid">
        <div><dt>Статус</dt><dd><Status status={project.status} /></dd></div>
        <div><dt>Приоритет</dt><dd>{priorities[project.priority]}</dd></div>
        <div><dt>Дата начала</dt><dd>{formatDate(project.start_date)}</dd></div>
        <div><dt>Срок</dt><dd>{formatDate(project.due_date)}</dd></div>
        <div><dt>Клиент</dt><dd>{project.client_name ?? "—"}</dd></div>
        <div><dt>Бюджет</dt><dd>{project.budget === null ? "—" : `${project.budget} ${project.currency}`}</dd></div>
        <div><dt>Доступ</dt><dd>{project.role === "owner" ? "Владелец" : "Участник"}</dd></div>
        <div><dt>Репозиторий</dt><dd>{repository
          ? <a className="repository-link" href={repository} target="_blank" rel="noreferrer">Открыть репозиторий <ExternalLink size={13} /></a>
          : "—"}</dd></div>
      </dl>
    </div>
  );
}

function ProjectForm({ project, pending, onCancel, onSubmit }: {
  project: Project | null;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (fields: ProjectFields) => void;
}) {
  const [validationError, setValidationError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: keyof ProjectFields) => String(data.get(key) ?? "").trim();
    const fields: ProjectFields = {
      name: value("name"),
      code: value("code").toUpperCase(),
      description: value("description") || null,
      status: value("status") as ProjectFields["status"],
      priority: value("priority") as ProjectFields["priority"],
      start_date: value("start_date") || null,
      due_date: value("due_date") || null,
      budget: value("budget").replace(",", ".") || null,
      currency: value("currency").toUpperCase(),
      client_name: value("client_name") || null,
      repository_url: value("repository_url") || null,
    };

    if (!fields.name) return setValidationError("Введите название проекта.");
    if (fields.start_date && fields.due_date && fields.due_date < fields.start_date) {
      return setValidationError("Срок не может быть раньше даты начала.");
    }
    if (fields.repository_url && !repositoryLink(fields.repository_url)) {
      return setValidationError("Укажите HTTP(S)-адрес репозитория.");
    }
    setValidationError("");
    onSubmit(fields);
  }

  return (
    <form onSubmit={submit}>
      <div className="dialog-body">
        {validationError && <p className="alert" role="alert">{validationError}</p>}
        <fieldset className="form-grid" disabled={pending}>
          <label>Название<input name="name" defaultValue={project?.name} maxLength={160} required /></label>
          <label>Код<input name="code" defaultValue={project?.code} maxLength={32}
            pattern={"[A-Za-z0-9][A-Za-z0-9_\\-]{0,31}"} title="Буквы A–Z, цифры, дефис и подчёркивание" placeholder="SED-01" required /></label>
          <label>Статус<select name="status" defaultValue={project?.status ?? "draft"}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Приоритет<select name="priority" defaultValue={project?.priority ?? "medium"}>
            {Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Дата начала<input type="date" name="start_date" min="0001-01-01" max="9999-12-31" defaultValue={project?.start_date ?? ""} /></label>
          <label>Срок<input type="date" name="due_date" min="0001-01-01" max="9999-12-31" defaultValue={project?.due_date ?? ""} /></label>
          <label>Бюджет<input name="budget" inputMode="decimal" pattern={"[0-9]{1,10}([.,][0-9]{1,2})?"}
            title="До 10 цифр до разделителя и до 2 после" defaultValue={project?.budget ?? ""} placeholder="0,00" /></label>
          <label>Валюта<input name="currency" pattern="[A-Za-z]{3}" maxLength={3} title="Три латинские буквы"
            defaultValue={project?.currency ?? "KGS"} required /></label>
          <label>Клиент<input name="client_name" defaultValue={project?.client_name ?? ""} maxLength={160} /></label>
          <label>Адрес репозитория<input name="repository_url" type="url" defaultValue={project?.repository_url ?? ""} maxLength={2048} placeholder="https://…" /></label>
          <label className="span-all">Описание<textarea name="description" defaultValue={project?.description ?? ""} maxLength={10000} rows={3} /></label>
        </fieldset>
      </div>
      <footer className="dialog-actions">
        <button className="button secondary" type="button" disabled={pending} onClick={onCancel}>Отмена</button>
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Сохраняем…" : project ? "Сохранить изменения" : "Создать проект"}
        </button>
      </footer>
    </form>
  );
}
