import { readdir, readFile } from "node:fs/promises";
import { pool, transaction } from "../lib/db.ts";
if (!process.env.DATABASE_URL)
  throw new Error("Isi DATABASE_URL terlebih dahulu.");
const dir = new URL("../migrations/", import.meta.url);
try {
  await transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(51687022)");
    await db.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const name of (await readdir(dir))
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      if (
        (
          await db.query("SELECT 1 FROM schema_migrations WHERE name=$1", [
            name,
          ])
        ).rowCount
      )
        continue;
      await db.query(await readFile(new URL(name, dir), "utf8"));
      await db.query("INSERT INTO schema_migrations(name) VALUES ($1)", [name]);
      console.log("Migrasi diterapkan", name);
    }
  });
} finally {
  await pool.end();
}
