import { Router } from "express";
import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "./db.ts";
import { HttpError } from "./http.ts";
import { hashPassword, verifyPassword } from "./password.ts";

declare module "express-serve-static-core" {
  interface Locals {
    userId: string;
  }
}

const jwtSecret = process.env.JWT_SECRET ?? "";
if (Buffer.byteLength(jwtSecret) < 32) {
  throw new Error("JWT_SECRET must be at least 32 bytes");
}

const issuer = "sed-mini";
const audience = "sed-mini-api";

export const uuid = z.uuid();
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email()).meta({ format: "email" });
export const inputText = (max: number) => z.string().trim().min(1).max(max).refine(
  (value) => !value.includes("\u0000"), "Text must not contain a null character",
);

export const credentials = z.strictObject({
  email,
  password: z.string().min(8).max(128).meta({ format: "password", writeOnly: true }),
});
export const registration = credentials.extend({ name: inputText(120) });

function issueToken(userId: string): string {
  return jwt.sign({}, jwtSecret, {
    algorithm: "HS256",
    subject: userId,
    issuer,
    audience,
    expiresIn: "1h",
  });
}

export const requireAuth: RequestHandler = (request, response, next) => {
  const token = request.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) {
    throw new HttpError(401, "Bearer token is required");
  }

  try {
    const claims = jwt.verify(token, jwtSecret, { algorithms: ["HS256"], issuer, audience });
    if (typeof claims === "string" || typeof claims.exp !== "number") {
      throw new Error("Invalid JWT claims");
    }
    response.locals.userId = uuid.parse(claims.sub);
  } catch {
    throw new HttpError(401, "Invalid or expired token");
  }

  next();
};

export const authRouter = Router();

authRouter.post("/register", async (request, response) => {
  const { email, password, name } = registration.parse(request.body);
  const passwordHash = await hashPassword(password);
  const { rows: [user] } = await pool.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, email, name, created_at`,
    [email, name, passwordHash],
  );

  response.status(201).json({ user, token: issueToken(user!.id) });
});

authRouter.post("/login", async (request, response) => {
  const { email, password } = credentials.parse(request.body);
  const { rows: [user] } = await pool.query<{ id: string; password_hash: string }>(
    "SELECT id, email, name, created_at, password_hash FROM users WHERE email = $1",
    [email],
  );

  const matched = await verifyPassword(password, user?.password_hash);
  if (!user || !matched) {
    throw new HttpError(401, "Invalid email or password");
  }

  const { password_hash: _passwordHash, ...profile } = user;
  response.json({ user: profile, token: issueToken(user.id) });
});

authRouter.get("/me", requireAuth, async (_request, response) => {
  const { rows: [user] } = await pool.query(
    "SELECT id, email, name, created_at FROM users WHERE id = $1",
    [response.locals.userId],
  );
  if (!user) {
    throw new HttpError(401, "User no longer exists");
  }

  response.json({ user });
});
