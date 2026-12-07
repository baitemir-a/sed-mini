import { pool } from "./db.ts";
import { hashPassword } from "./password.ts";

const password = "sed-demo-2026";
const users = {
  owner: {
    id: "bb84dc69-6847-474b-9000-000000000001",
    email: "owner@sed-mini.test",
    name: "Айдана Садыкова",
  },
  member: {
    id: "bb84dc69-6847-474b-9000-000000000002",
    email: "member@sed-mini.test",
    name: "Нурбек Асанов",
  },
  viewer: {
    id: "bb84dc69-6847-474b-9000-000000000003",
    email: "viewer@sed-mini.test",
    name: "Мээрим Осмонова",
  },
};

type DemoUser = keyof typeof users;

interface DemoProject {
  id: string;
  code: string;
  name: string;
  description: string;
  status: "draft" | "active" | "completed" | "archived";
  priority: "low" | "medium" | "high";
  startDate?: string;
  dueDate?: string;
  budget?: string;
  client?: string;
  repository?: string;
  owner: DemoUser;
  members: DemoUser[];
}

const projects: DemoProject[] = [
  {
    id: "bb84dc69-6847-474b-9000-000000000101",
    code: "DEMO-KB",
    name: "База инструкций",
    description: "Собрать инструкции по Wi-Fi, VPN и настройке рабочих устройств.",
    status: "active",
    priority: "high",
    startDate: "2026-12-01",
    dueDate: "2027-01-15",
    budget: "125000.00",
    client: "ИТ-отдел",
    repository: "https://example.com/sed-mini/knowledge-base",
    owner: "owner",
    members: ["member", "viewer"],
  },
  {
    id: "bb84dc69-6847-474b-9000-000000000102",
    code: "DEMO-ACCESS",
    name: "Пересмотр прав доступа",
    description: "Проверить доступ сотрудников к внутренним документам.",
    status: "active",
    priority: "high",
    startDate: "2026-12-07",
    dueDate: "2026-12-25",
    client: "Информационная безопасность",
    owner: "owner",
    members: ["member"],
  },
  {
    id: "bb84dc69-6847-474b-9000-000000000103",
    code: "DEMO-ONBOARDING",
    name: "Адаптация сотрудников",
    description: "Подготовить памятку и чек-лист на первую рабочую неделю.",
    status: "draft",
    priority: "medium",
    client: "Отдел кадров",
    owner: "member",
    members: ["owner"],
  },
  {
    id: "bb84dc69-6847-474b-9000-000000000104",
    code: "DEMO-INVENTORY",
    name: "Инвентаризация техники",
    description: "Сверить список ноутбуков и периферии с данными по отделам.",
    status: "completed",
    priority: "medium",
    startDate: "2026-10-12",
    dueDate: "2026-11-06",
    budget: "38000.00",
    client: "Административный отдел",
    owner: "owner",
    members: [],
  },
  {
    id: "bb84dc69-6847-474b-9000-000000000105",
    code: "DEMO-ARCHIVE",
    name: "Архив шаблонов документов",
    description: "Сохранить старые версии заявлений, форм и служебных записок.",
    status: "archived",
    priority: "low",
    startDate: "2026-09-01",
    dueDate: "2026-10-15",
    owner: "owner",
    members: ["viewer"],
  },
];

let addedUsers = 0;
let addedProjects = 0;

try {
  const demoUsers = await Promise.all(Object.values(users).map(async (user) => ({
    ...user,
    passwordHash: await hashPassword(password),
  })));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const user of demoUsers) {
      const { rowCount } = await client.query(
        `INSERT INTO users (id, email, name, password_hash)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [user.id, user.email, user.name, user.passwordHash],
      );
      addedUsers += rowCount ?? 0;
    }

    for (const project of projects) {
      const { rowCount } = await client.query(
        `INSERT INTO projects (
           id, code, name, description, status, priority, start_date, due_date,
           budget, client_name, repository_url
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [
          project.id, project.code, project.name, project.description, project.status, project.priority,
          project.startDate ?? null, project.dueDate ?? null, project.budget ?? null,
          project.client ?? null, project.repository ?? null,
        ],
      );

      // Apply demo memberships only on creation so reruns respect access changes.
      if (!rowCount) continue;
      await client.query(
        "INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'owner')",
        [project.id, users[project.owner].id],
      );
      for (const member of project.members) {
        await client.query(
          "INSERT INTO project_members (project_id, user_id) VALUES ($1, $2)",
          [project.id, users[member].id],
        );
      }
      addedProjects++;
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}

console.log(`Добавлено пользователей: ${addedUsers}. Добавлено проектов: ${addedProjects}.`);
