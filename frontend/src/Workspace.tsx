import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Folder, FolderOpen, LayoutGrid, LogOut, Plus, Search } from "lucide-react";
import { Brand } from "./Brand";
import { describeError, projectApi, statuses } from "./api";
import type { Project, User } from "./api";
import { ProjectDialog } from "./ProjectDialog";

import { formatDate, Status } from "./ProjectDisplay";

export function Workspace({ token, user, onSignOut }: {
  token: string;
  user: User;
  onSignOut: (expired?: boolean) => void;
}) {
  const api = useMemo(() => projectApi(token, () => onSignOut(true)), [token, onSignOut]);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [dialog, setDialog] = useState<{ id?: string } | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api.list(controller.signal).then(({ projects }) => setProjects(projects)).catch((error: unknown) => {
      if (!controller.signal.aborted) setError(describeError(error));
    });
    return () => controller.abort();
  }, [api, attempt]);

  const normalizedQuery = query.trim().toLocaleLowerCase("ru");
  const visible = projects?.filter((project) =>
    (!status || project.status === status)
    && [project.name, project.code, project.client_name].some((value) =>
      value?.toLocaleLowerCase("ru").includes(normalizedQuery),
    ),
  );

  function create() {
    setNotice("");
    setDialog({});
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Основная навигация">
          <a className="nav-link" href="./" aria-current="page"><LayoutGrid size={18} />Проекты</a>
        </nav>
        <div className="sidebar-profile">
          <span className="avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toLocaleUpperCase("ru")}</span>
          <div className="profile-text"><strong>{user.name}</strong><span>{user.email}</span></div>
          <button className="icon-button logout" type="button" aria-label="Выйти" title="Выйти" onClick={() => onSignOut()}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <main className="workspace-main">
        <header className="page-header">
          <div>
            <h1>Проекты</h1>
            <p className="muted">Управляйте проектами, к которым у вас есть доступ.</p>
          </div>
          <button className="button" disabled={!projects} onClick={create}><Plus size={18} />Новый проект</button>
        </header>

        {notice && <p className="notice" role="status">{notice}</p>}
        <section className="project-panel" aria-label="Список проектов">
          <div className="toolbar">
            <div className="search-control">
              <Search size={18} aria-hidden="true" />
              <input type="search" aria-label="Поиск проектов" placeholder="Поиск по названию, коду или клиенту"
                value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
            <select aria-label="Статус проекта" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">Все статусы</option>
              {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {error ? (
            <div className="empty-state">
              <p className="alert" role="alert">{error}</p>
              <button className="button secondary" onClick={() => {
                setError("");
                setAttempt((value) => value + 1);
              }}>Повторить</button>
            </div>
          ) : !visible ? <p className="empty-state muted" role="status">Загружаем проекты…</p> : visible.length ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Проект</th><th>Статус</th><th>Срок</th><th>Доступ</th><th><span className="sr-only">Действия</span></th></tr></thead>
                <tbody>
                  {visible.map((project) => (
                    <tr key={project.id}>
                      <td>
                        <button className="project-link" onClick={() => { setNotice(""); setDialog({ id: project.id }); }}>
                          <span className="project-icon"><Folder size={19} /></span>
                          <span><strong>{project.name}</strong><small>{project.code}</small></span>
                        </button>
                      </td>
                      <td><Status status={project.status} /></td>
                      <td>{formatDate(project.due_date)}</td>
                      <td>{project.role === "owner" ? "Владелец" : "Участник"}</td>
                      <td><button className="icon-button" aria-label={`Открыть проект: ${project.name}`} onClick={() => {
                        setNotice("");
                        setDialog({ id: project.id });
                      }}><ArrowUpRight size={18} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <span className="empty-icon"><FolderOpen size={26} strokeWidth={1.7} /></span>
              <h2>{query.trim() || status ? "Проекты не найдены" : "Проектов пока нет"}</h2>
              <p className="muted">{query.trim() || status ? "Измените запрос или сбросьте фильтры." : "Создайте первый проект, чтобы начать работу."}</p>
              {query.trim() || status
                ? <button className="button secondary" onClick={() => { setQuery(""); setStatus(""); }}>Сбросить фильтры</button>
                : <button className="button secondary" onClick={create}><Plus size={17} />Создать проект</button>}
            </div>
          )}
        </section>
      </main>

      {dialog && <ProjectDialog api={api} id={dialog.id} onClose={() => setDialog(null)}
        onSave={(project) => {
          setProjects((current) => dialog.id
            ? (current ?? []).map((item) => item.id === project.id ? project : item)
            : [project, ...(current ?? [])],
          );
          if (!dialog.id) { setQuery(""); setStatus(""); }
          setNotice(dialog.id ? "Изменения сохранены." : "Проект создан.");
          setDialog(null);
        }}
        onDelete={(id) => {
          setProjects((current) => current?.filter((item) => item.id !== id) ?? []);
          setNotice("Проект удалён.");
          setDialog(null);
        }}
        onMissing={(id) => setProjects((current) => current?.filter((item) => item.id !== id) ?? [])}
      />}
    </div>
  );
}
