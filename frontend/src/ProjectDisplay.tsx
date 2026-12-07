import { statuses } from "./api";
import type { Project } from "./api";

export function formatDate(date: string | null) {
  return date ? new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(date)) : "—";
}

export function Status({ status }: { status: Project["status"] }) {
  return <span className={`status status-${status}`}><span aria-hidden="true" />{statuses[status]}</span>;
}
