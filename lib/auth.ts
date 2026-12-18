import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { pool } from "./db";
import { hash } from "./secrets";

export const sessionCookie = "platform_admin";
export async function requireAdmin(): Promise<{ id: string; email: string }> {
  const token = (await cookies()).get(sessionCookie)?.value;
  const admin =
    token &&
    (
      await pool.query(
        `SELECT a.id,a.email FROM admin_sessions s
    JOIN admin_users a ON a.id=s.admin_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.enabled`,
        [hash(token)],
      )
    ).rows[0];
  if (!admin) redirect("/login");
  return admin;
}
