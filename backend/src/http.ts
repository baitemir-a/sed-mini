import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: "Invalid request",
      details: error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
    });
  } else if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
  } else if (error.type === "entity.parse.failed") {
    response.status(400).json({ error: "Malformed JSON" });
  } else if (error.type === "entity.too.large") {
    response.status(413).json({ error: "Request body is too large" });
  } else if (error.code === "23505" && error.constraint === "users_email_key") {
    response.status(409).json({ error: "Email is already registered" });
  } else if (error.code === "23505" && error.constraint === "projects_code_key") {
    response.status(409).json({ error: "Project code is already in use" });
  } else if (error.code === "23514" && error.constraint === "projects_date_range") {
    response.status(400).json({ error: "due_date must be on or after start_date" });
  } else {
    console.error(error);
    response.status(500).json({ error: "Internal server error" });
  }
};
