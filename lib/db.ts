import pg from "pg";
import type { PoolClient } from "pg";

const cached = globalThis as typeof globalThis & { platformPool?: pg.Pool };
export const pool = (cached.platformPool ??= new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: "-c timezone=UTC",
}));

export async function transaction<T>(
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function audit(
  db: PoolClient,
  admin: string | null,
  client: string | null,
  action: string,
  target: string,
  metadata: Record<string, string> = {},
) {
  await db.query(
    `INSERT INTO audit_logs(admin_id,client_id,actor_type,action,target_id,metadata)
    VALUES ($1,$2,$3,$4,$5,$6)`,
    [admin, client, admin ? "admin" : "installation", action, target, metadata],
  );
}

// One shared window across processes. No reliance on client-supplied forwarding headers.
export async function allowed(scope: string, maximum: number) {
  const { rows } = await pool.query(
    `INSERT INTO attempt_windows VALUES ($1,date_trunc('minute',clock_timestamp()),1)
    ON CONFLICT(scope) DO UPDATE SET bucket=excluded.bucket,
    attempts=CASE WHEN attempt_windows.bucket=excluded.bucket THEN attempt_windows.attempts+1 ELSE 1 END
    RETURNING attempts`,
    [scope],
  );
  return rows[0].attempts <= maximum;
}
