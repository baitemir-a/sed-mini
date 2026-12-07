import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Download, FileText, Plus, Trash2 } from "lucide-react";
import { describeError } from "./api";
import type { Project, ProjectFile, projectApi } from "./api";

export function ProjectFiles({ project, api }: {
  project: Project;
  api: ReturnType<typeof projectApi>;
}) {
  const titleId = useId();
  const officialInput = useRef<HTMLInputElement>(null);
  const attachmentInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ProjectFile[] | null>(null);
  const [readError, setReadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const canEdit = project.role === "owner";

  useEffect(() => {
    const controller = new AbortController();
    api.files(project.id, controller.signal).then(({ files }) => {
      if (!controller.signal.aborted) setFiles(files);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setReadError(describeError(error));
    });
    return () => controller.abort();
  }, [api, project.id, attempt]);

  async function action(run: () => Promise<void>) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      await run();
    } catch (error) {
      setError(describeError(error));
    } finally {
      setPending(false);
    }
  }

  function upload(event: ChangeEvent<HTMLInputElement>, kind: ProjectFile["kind"]) {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!selected.length) return;
    void action(async () => {
      for (const pdf of selected) {
        try {
          const { file } = await api.uploadPDF(project.id, kind, pdf);
          setFiles((current) => [file, ...(current ?? []).filter((item) => kind !== "official" || item.kind !== "official")]);
        } catch (error) {
          setError(`${pdf.name}: ${describeError(error)}`);
          return;
        }
      }
      setNotice(kind === "official" ? "Официальный PDF сохранён." : `Загружено приложений: ${selected.length}.`);
    });
  }

  function download(file: ProjectFile) {
    void action(async () => {
      const pdf = await api.downloadPDF(project.id, file.id);
      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  }

  function renderFile(file: ProjectFile) {
    return (
      <li className="pdf-row" key={file.id}>
        <FileText size={18} aria-hidden="true" />
        <span className="pdf-name">{file.filename}</span>
        <button className="icon-button" type="button" aria-label={`Скачать ${file.filename}`} disabled={pending} onClick={() => download(file)}>
          <Download size={17} />
        </button>
        {canEdit && file.kind === "attachment" && (
          <button className="icon-button" type="button" aria-label={`Удалить ${file.filename}`} disabled={pending}
            onClick={() => setConfirmDelete(file.id)}>
            <Trash2 size={17} />
          </button>
        )}
        {confirmDelete === file.id && (
          <div className="pdf-confirm">
            <span>Удалить приложение?</span>
            <button className="button secondary" disabled={pending} onClick={() => setConfirmDelete(null)}>Отмена</button>
            <button className="button danger" disabled={pending} onClick={() => void action(async () => {
              await api.removePDF(project.id, file.id);
              setFiles((current) => current?.filter((item) => item.id !== file.id) ?? []);
              setConfirmDelete(null);
              setNotice("Приложение удалено.");
            })}>Удалить приложение</button>
          </div>
        )}
      </li>
    );
  }

  const official = files?.find((file) => file.kind === "official");
  const attachments = files?.filter((file) => file.kind === "attachment") ?? [];

  return (
    <section className="project-files dialog-body" aria-labelledby={titleId} aria-busy={pending}>
      <h3 id={titleId}>Документы проекта</h3>
      {readError ? <>
        <p className="alert" role="alert">{readError}</p>
        <button className="button secondary" onClick={() => {
          setReadError("");
          setAttempt((value) => value + 1);
        }}>Повторить</button>
      </> : !files ? <p className="muted" role="status">Загружаем список файлов…</p> : <>
        {error && <p className="alert" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {canEdit && <>
          <input type="file" ref={officialInput} accept="application/pdf,.pdf" hidden onChange={(event) => upload(event, "official")} />
          <input type="file" ref={attachmentInput} accept="application/pdf,.pdf" hidden multiple onChange={(event) => upload(event, "attachment")} />
        </>}
        <div className="pdf-heading">
          <h4>Официальный PDF</h4>
          {canEdit && <button className="button secondary" disabled={pending} onClick={() => officialInput.current?.click()}>
            {official ? "Заменить PDF" : "Загрузить PDF"}
          </button>}
        </div>
        {official ? <ul className="pdf-list">{renderFile(official)}</ul> : <p className="muted">Файл ещё не загружен.</p>}
        <div className="pdf-heading">
          <h4>Приложения</h4>
          {canEdit && <button className="button secondary" disabled={pending} onClick={() => attachmentInput.current?.click()}>
            <Plus size={15} />Добавить PDF
          </button>}
        </div>
        {attachments.length
          ? <ul className="pdf-list">{attachments.map(renderFile)}</ul>
          : <p className="muted">Приложений пока нет.</p>}
        {canEdit && <p className="pdf-limit muted">До 20 МБ на файл</p>}
      </>}
    </section>
  );
}
