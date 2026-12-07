import { readFile, readdir } from "node:fs/promises";
import { pool } from "./db.ts";

try {
  const directory = new URL("../sql/", import.meta.url);
  const migrations = (await readdir(directory)).filter((file) => /^\d+_.*\.sql$/.test(file)).sort();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(17236101)");
    for (const file of migrations) {
      await client.query(await readFile(new URL(file, directory), "utf8"));
    }
    await client.query("COMMIT");
    console.log("PostgreSQL schema is ready");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
