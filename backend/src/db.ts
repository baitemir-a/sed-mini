import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

// PostgreSQL DATE values are calendar dates and have no time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });

pool.on("error", (error) => console.error("PostgreSQL connection error:", error));
