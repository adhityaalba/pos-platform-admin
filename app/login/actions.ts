"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { allowed, pool } from "@/lib/db";
import { hash, passwordMatches, secret } from "@/lib/secrets";
import { sessionCookie } from "@/lib/auth";

export async function login(_: unknown, data: FormData) {
  const identifier = String(data.get("email")).trim().toLowerCase();
  const password = String(data.get("password"));
  if (!(await allowed("admin-login", 30)))
    return { error: "Terlalu banyak percobaan. Coba lagi setelah satu menit." };
  const admin = (
    await pool.query(
      "SELECT id,password_hash FROM admin_users WHERE (email=$1 OR username=$1) AND enabled",
      [identifier],
    )
  ).rows[0];
  if (
    password.length > 256 ||
    !(await passwordMatches(password, admin?.password_hash)) ||
    !admin
  )
    return { error: "Data login tidak sesuai." };
  const token = secret("adm");
  await pool.query("DELETE FROM admin_sessions WHERE expires_at <= now()");
  await pool.query(
    "INSERT INTO admin_sessions VALUES ($1,$2,now()+interval '8 hours')",
    [hash(token), admin.id],
  );
  (await cookies()).set(sessionCookie, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: 28800,
  });
  redirect("/");
}
export async function logout() {
  const jar = await cookies();
  await pool.query("DELETE FROM admin_sessions WHERE token_hash=$1", [
    hash(jar.get(sessionCookie)?.value ?? ""),
  ]);
  jar.delete(sessionCookie);
  redirect("/login");
}
