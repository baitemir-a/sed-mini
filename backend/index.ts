import express from "express";
import swaggerUi from "swagger-ui-express";
import { authRouter } from "./src/auth.ts";
import { pool } from "./src/db.ts";
import { handleError, HttpError } from "./src/http.ts";
import { openApi } from "./src/openapi.ts";
import { projectsRouter } from "./src/projects.ts";
import { startPDFCleanup } from "./src/storage.ts";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port");
}

// Check the connection and the initial migration before accepting requests.
try {
  await pool.query("SELECT 1 FROM project_files LIMIT 0");
} catch (error) {
  await pool.end();
  throw new Error("PostgreSQL is unavailable or the schema is missing. Check DATABASE_URL and run npm run db:migrate.", {
    cause: error,
  });
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.get("/openapi.json", (_request, response) => {
  response.json(openApi);
});
app.use("/docs", swaggerUi.serve, swaggerUi.setup(undefined, {
  customSiteTitle: "SED Mini API",
  swaggerOptions: { url: "/openapi.json", validatorUrl: null },
}));
app.get("/health", async (_request, response) => {
  await pool.query("SELECT 1");
  response.json({ status: "ok" });
});
app.use("/auth", authRouter);
app.use("/projects", projectsRouter);
app.use(() => {
  throw new HttpError(404, "Route not found");
});
app.use(handleError);

const stopPDFCleanup = startPDFCleanup();
const server = app.listen(port, host, () => {
  console.log(`API listening on http://${host}:${port}`);
});

function shutdown() {
  stopPDFCleanup();
  server.close(() => {
    void pool.end();
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
