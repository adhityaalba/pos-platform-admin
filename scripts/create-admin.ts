import { pool, transaction, audit } from "../lib/db.ts";
import { passwordHash } from "../lib/secrets.ts";
const email = process.argv[2]?.trim().toLowerCase();
const chunks = [];
if (
  !process.env.DATABASE_URL ||
  !email?.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) ||
  process.stdin.isTTY
)
  throw new Error(
    "Isi DATABASE_URL dan berikan email sebagai argumen serta sandi lewat stdin (lihat README).",
  );
for await (const chunk of process.stdin) chunks.push(chunk);
const password = Buffer.concat(chunks)
  .toString()
  .replace(/\r?\n$/, "");
if (password.length < 12 || password.length > 256)
  throw new Error("Gunakan sandi 12–256 karakter.");
try {
  await transaction(async (db) => {
    const { rows } = await db.query(
      "INSERT INTO admin_users(email,password_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id",
      [email, await passwordHash(password)],
    );
    if (!rows.length) throw new Error("Email sudah terdaftar.");
    await audit(db, rows[0].id, null, "Admin dibuat", rows[0].id);
  });
  console.log("Superadmin berhasil dibuat.");
} finally {
  await pool.end();
}
