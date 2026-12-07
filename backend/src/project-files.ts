import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import express, { Router } from "express";
import type { RequestHandler } from "express";
import { z } from "zod";
import { uuid } from "./auth.ts";
import { pool } from "./db.ts";
import { HttpError } from "./http.ts";
import { readPDF, storePDF } from "./storage.ts";

const pdfLimit = 20 * 1024 * 1024;
export const fileMetadata = z.object({
  id: uuid,
  kind: z.enum(["official", "attachment"]),
  filename: z.string(),
  size_bytes: z.number().int().positive(),
  created_at: z.iso.datetime(),
});
type FileRow = Omit<z.infer<typeof fileMetadata>, "created_at"> & { created_at: Date };
const fileColumns = "id, kind, filename, size_bytes, created_at";
const filenameSchema = z.string().trim().min(5).max(255).regex(/^[^/\\\u0000-\u001f\u007f]+\.pdf$/i);

const accessSql = `SELECT p.id FROM projects p JOIN project_members m ON m.project_id = p.id
                   WHERE p.id = $1 AND m.user_id = $2`;

const requireOwner: RequestHandler = async (request, response, next) => {
  const id = uuid.parse(request.params.id);
  const { rowCount } = await pool.query(`${accessSql} AND m.role = 'owner'`, [id, response.locals.userId]);
  if (!rowCount) throw new HttpError(404, "Project not found");
  next();
};

export const projectFilesRouter = Router({ mergeParams: true });

projectFilesRouter.get<{ id: string }>("/", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const { rows } = await pool.query<FileRow | { id: null }>(
    `SELECT f.id, f.kind, f.filename, f.size_bytes, f.created_at
     FROM projects p JOIN project_members m ON m.project_id = p.id
     LEFT JOIN project_files f ON f.project_id = p.id
     WHERE p.id = $1 AND m.user_id = $2
     ORDER BY f.created_at DESC, f.id`,
    [id, response.locals.userId],
  );
  if (!rows.length) throw new HttpError(404, "Project not found");
  response.json({ files: rows.filter((file) => file.id !== null) });
});

const pdfBody = express.raw({ type: "application/pdf", limit: pdfLimit, inflate: false });

function upload(kind: "official" | "attachment"): RequestHandler {
  return async (request, response) => {
    const id = uuid.parse(request.params.id);
    const filename = filenameSchema.parse(request.query.filename);
    if (!Buffer.isBuffer(request.body) || request.body.subarray(0, 5).toString() !== "%PDF-") {
      throw new HttpError(415, "A PDF file is required");
    }

    const fileId = randomUUID();
    const key = `projects/${id}/${fileId}.pdf`;
    // Keep a durable cleanup entry for uploads interrupted before commit.
    await pool.query(
      "INSERT INTO pdf_object_cleanup (object_key, retry_at) VALUES ($1, now() + interval '10 minutes')",
      [key],
    );

    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      const { rowCount } = await connection.query(`${accessSql} AND m.role = 'owner' FOR UPDATE OF p`, [
        id, response.locals.userId,
      ]);
      if (!rowCount) throw new HttpError(404, "Project not found");
      const reservation = await connection.query("SELECT 1 FROM pdf_object_cleanup WHERE object_key = $1 FOR UPDATE", [key]);
      if (!reservation.rowCount) throw new HttpError(503, "PDF storage unavailable");

      await storePDF(key, request.body);
      if (kind === "official") {
        await connection.query("DELETE FROM project_files WHERE project_id = $1 AND kind = 'official'", [id]);
      }

      const { rows: [file] } = await connection.query<FileRow>(
        `INSERT INTO project_files (id, project_id, kind, object_key, filename, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${fileColumns}`,
        [fileId, id, kind, key, filename, request.body.length],
      );
      await connection.query("DELETE FROM pdf_object_cleanup WHERE object_key = $1", [key]);
      await connection.query("COMMIT");
      response.status(201).json({ file });
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  };
}

projectFilesRouter.put("/official", requireOwner, pdfBody, upload("official"));
projectFilesRouter.post("/attachments", requireOwner, pdfBody, upload("attachment"));

projectFilesRouter.get<{ id: string; fileId: string }>("/:fileId", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const fileId = uuid.parse(request.params.fileId);
  const { rows: [file] } = await pool.query<{ filename: string; object_key: string; size_bytes: number }>(
    `SELECT f.filename, f.object_key, f.size_bytes FROM project_files f JOIN project_members m ON m.project_id = f.project_id
     WHERE f.project_id = $1 AND m.user_id = $2 AND f.id = $3`,
    [id, response.locals.userId, fileId],
  );
  if (!file) throw new HttpError(404, "File not found");

  const controller = new AbortController();
  response.once("close", () => controller.abort());
  const stream = await readPDF(file.object_key, AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]));
  response.attachment(file.filename);
  response.type("application/pdf");
  response.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Length": String(file.size_bytes) });
  await pipeline(stream, response);
});

projectFilesRouter.delete<{ id: string; fileId: string }>("/:fileId", async (request, response) => {
  const id = uuid.parse(request.params.id);
  const fileId = uuid.parse(request.params.fileId);
  const { rowCount } = await pool.query(
    `DELETE FROM project_files f USING project_members m
     WHERE f.project_id = $1 AND m.project_id = f.project_id AND m.user_id = $2
       AND m.role = 'owner' AND f.id = $3 AND f.kind = 'attachment'`,
    [id, response.locals.userId, fileId],
  );
  if (!rowCount) throw new HttpError(404, "File not found");
  response.status(204).end();
});
