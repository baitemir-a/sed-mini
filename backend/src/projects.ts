import { Router } from "express";
import { z } from "zod";
import { email, inputText, requireAuth, uuid } from "./auth.ts";
import { pool } from "./db.ts";
import { HttpError } from "./http.ts";
import { projectFilesRouter } from "./project-files.ts";

const date = z.iso.date().refine((value) => !value.startsWith("0000"), "Year must be at least 0001");
export const projectFields = {
  name: inputText(160),
  code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/),
  description: inputText(10000).nullable(),
  status: z.enum(["draft", "active", "completed", "archived"]),
  priority: z.enum(["low", "medium", "high"]),
  start_date: date.nullable(),
  due_date: date.nullable(),
  budget: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  client_name: inputText(160).nullable(),
  repository_url: inputText(2048)
    .pipe(z.url({ protocol: /^https?$/ }))
    .meta({ format: "uri", description: "HTTP(S)-адрес репозитория" })
    .nullable(),
};

export const createProject = z.strictObject({
  name: projectFields.name,
  code: projectFields.code,
  description: projectFields.description.optional(),
  status: projectFields.status.default("draft"),
  priority: projectFields.priority.default("medium"),
  start_date: projectFields.start_date.optional(),
  due_date: projectFields.due_date.optional(),
  budget: projectFields.budget.optional(),
  currency: projectFields.currency.default("KGS"),
  client_name: projectFields.client_name.optional(),
  repository_url: projectFields.repository_url.optional(),
});

export const updateProject = z.strictObject(projectFields).partial().refine(
  (value) => Object.keys(value).length > 0, "Provide at least one project field",
);
export const memberInput = z.strictObject({ email });

export const projectsRouter = Router();
projectsRouter.use(requireAuth);
projectsRouter.use("/:id/files", projectFilesRouter);

projectsRouter.get("/", async (_request, response) => {
  const { rows: projects } = await pool.query(
    `SELECT p.*, m.role
     FROM projects p
     JOIN project_members m ON m.project_id = p.id
     WHERE m.user_id = $1
     ORDER BY p.created_at DESC, p.id`,
    [response.locals.userId],
  );
  response.json({ projects });
});

projectsRouter.post("/", async (request, response) => {
  const project = createProject.parse(request.body);
  const { rows: [created] } = await pool.query(
    `WITH created AS (
       INSERT INTO projects (
         name, code, description, status, priority, start_date, due_date,
         budget, currency, client_name, repository_url
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *
     ), membership AS (
       INSERT INTO project_members (project_id, user_id, role)
       SELECT id, $12, 'owner' FROM created
       RETURNING project_id, role
     )
     SELECT created.*, membership.role
     FROM created JOIN membership ON membership.project_id = created.id`,
    [
      project.name, project.code, project.description, project.status, project.priority,
      project.start_date, project.due_date, project.budget, project.currency,
      project.client_name, project.repository_url, response.locals.userId,
    ],
  );
  response.status(201).json({ project: created });
});

projectsRouter.get("/:id", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const { rows: [project] } = await pool.query(
    `SELECT p.*, m.role
     FROM projects p
     JOIN project_members m ON m.project_id = p.id
     WHERE p.id = $1 AND m.user_id = $2`,
    [id, response.locals.userId],
  );
  if (!project) throw new HttpError(404, "Project not found");

  response.json({ project });
});

projectsRouter.patch("/:id", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const changes = updateProject.parse(request.body);

  // Column names come from the fixed schema above. Request values use SQL parameters.
  const columns = (Object.keys(projectFields) as (keyof typeof projectFields)[])
    .filter((column) => Object.hasOwn(changes, column));
  const assignments = columns.map((column, index) => `${column} = $${index + 3}`);
  const { rows: [project] } = await pool.query(
    `UPDATE projects p
     SET ${assignments.join(", ")}, updated_at = now()
     FROM project_members m
     WHERE p.id = $1 AND m.project_id = p.id AND m.user_id = $2 AND m.role = 'owner'
     RETURNING p.*, m.role`,
    [id, response.locals.userId, ...columns.map((column) => changes[column])],
  );
  if (!project) throw new HttpError(404, "Project not found");

  response.json({ project });
});

projectsRouter.delete("/:id", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const { rowCount } = await pool.query(
    `DELETE FROM projects p
     USING project_members m
     WHERE p.id = $1 AND m.project_id = p.id AND m.user_id = $2 AND m.role = 'owner'`,
    [id, response.locals.userId],
  );
  if (!rowCount) throw new HttpError(404, "Project not found");

  response.status(204).end();
});

projectsRouter.get("/:id/members", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const { rows: members } = await pool.query(
    `SELECT u.id, u.email, u.name, m.role, m.joined_at
     FROM project_members owner
     JOIN project_members m ON m.project_id = owner.project_id
     JOIN users u ON u.id = m.user_id
     WHERE owner.project_id = $1 AND owner.user_id = $2 AND owner.role = 'owner'
     ORDER BY m.joined_at, u.id`,
    [id, response.locals.userId],
  );
  if (!members.length) throw new HttpError(404, "Project not found");

  response.json({ members });
});

projectsRouter.post("/:id/members", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const member = memberInput.parse(request.body);
  const { rows: [result] } = await pool.query<{
    project_found: boolean;
    user_found: boolean;
    added: boolean;
  }>(
    `WITH target_project AS (
       SELECT p.id
       FROM projects p
       JOIN project_members m ON m.project_id = p.id
       WHERE p.id = $1 AND m.user_id = $2 AND m.role = 'owner'
       FOR KEY SHARE OF p
     ), target_user AS (
       SELECT id FROM users WHERE email = $3 FOR KEY SHARE
     ), added AS (
       INSERT INTO project_members (project_id, user_id)
       SELECT p.id, u.id FROM target_project p CROSS JOIN target_user u
       ON CONFLICT (project_id, user_id) DO NOTHING
       RETURNING user_id
     )
     SELECT EXISTS (SELECT 1 FROM target_project) AS project_found,
            EXISTS (SELECT 1 FROM target_user) AS user_found,
            EXISTS (SELECT 1 FROM added) AS added`,
    [id, response.locals.userId, member.email],
  );
  if (!result?.project_found) throw new HttpError(404, "Project not found");
  if (!result.user_found) throw new HttpError(404, "User not found");

  response.status(result.added ? 201 : 204).end();
});

projectsRouter.delete("/:id/members/:userId", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const userId = uuid.parse(request.params.userId);
  const { rowCount } = await pool.query(
    `DELETE FROM project_members m
     USING project_members owner
     WHERE m.project_id = $1 AND m.user_id = $3 AND m.role = 'member'
       AND owner.project_id = m.project_id AND owner.user_id = $2 AND owner.role = 'owner'`,
    [id, response.locals.userId, userId],
  );
  if (!rowCount) throw new HttpError(404, "Project member not found");

  response.status(204).end();
});
