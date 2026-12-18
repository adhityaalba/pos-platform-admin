import type { PoolClient } from "pg";
import { audit } from "./db";
import { hash, secret, minutes } from "./secrets";

export class InputError extends Error {}
function field(f: FormData, key: string, max = 200) {
  const value = f.get(key);
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new InputError("Periksa kembali isian wajib dan panjang nilainya.");
  return value.trim();
}
function id(f: FormData, key: string) {
  const value = field(f, key);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new InputError("Identitas tidak valid.");
  return value;
}
function reason(f: FormData) {
  const value = field(f, "reason");
  if (/\b(?:act_|ins_|adm_|bearer\s)/i.test(value))
    throw new InputError("Alasan tidak boleh berisi kredensial.");
  return value;
}
function date(f: FormData, key: string) {
  if (!f.get(key)) return null;
  const raw = field(f, key);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw))
    throw new InputError("Tanggal tidak valid.");
  const value = new Date(raw + "+07:00");
  if (!Number.isFinite(value.getTime()))
    throw new InputError("Tanggal tidak valid.");
  return value;
}
export interface Result {
  message?: string;
  error?: string;
  code?: string;
  href?: string;
}

export async function clientChange(
  db: PoolClient,
  admin: string,
  op: string,
  f: FormData,
): Promise<Result> {
  if (op === "createClient") {
    const {
      rows: [client],
    } = await db.query(
      "INSERT INTO clients(name,owner_contact) VALUES ($1,$2) RETURNING id",
      [field(f, "name"), field(f, "contact")],
    );
    await audit(db, admin, client.id, "Klien dibuat", client.id);
    return { href: "/clients/" + client.id };
  }
  const client = id(f, "client");
  const row = (
    await db.query("SELECT status FROM clients WHERE id=$1 FOR UPDATE", [
      client,
    ])
  ).rows[0];
  if (!row) throw new InputError("Klien tidak ditemukan.");
  const log = (action: string, target = client, metadata = {}) =>
    audit(db, admin, client, action, target, metadata);
  if (op === "contact") {
    await db.query("UPDATE clients SET owner_contact=$2 WHERE id=$1", [
      client,
      field(f, "contact"),
    ]);
    await log("Kontak diperbarui");
  } else if (op === "status") {
    const status = field(f, "status");
    const labels: Record<string, string> = {
      active: "Klien diaktifkan kembali",
      suspended: "Klien ditangguhkan",
      archived: "Klien diarsipkan",
    };
    if (
      !Object.hasOwn(labels, status) ||
      status === row.status ||
      row.status === "archived"
    )
      throw new InputError("Perubahan status tidak berlaku.");
    const metadata = status === "suspended" ? { reason: reason(f) } : {};
    await db.query("UPDATE clients SET status=$2 WHERE id=$1", [
      client,
      status,
    ]);
    await log(labels[status], client, metadata);
  } else if (op === "subscribe") {
    if (row.status === "archived")
      throw new InputError("Klien sudah diarsipkan.");
    const version = id(f, "version");
    const offer = await db.query(
      `SELECT 1 FROM plan_versions v JOIN plans p ON p.id=v.plan_id
      WHERE v.id=$1 AND v.published_at IS NOT NULL AND NOT p.archived FOR SHARE OF p`,
      [version],
    );
    if (!offer.rowCount)
      throw new InputError("Pilih versi paket yang sudah terbit dan tersedia.");
    const now: Date = (await db.query("SELECT clock_timestamp() AS at")).rows[0]
      .at;
    const start = date(f, "start") ?? now;
    const end = date(f, "end");
    if (start < now || (end && end <= start))
      throw new InputError(
        "Kosongkan mulai untuk berlaku sekarang. Akhir harus sesudah mulai.",
      );
    await db.query(
      `UPDATE subscriptions SET ends_at=$2 WHERE client_id=$1 AND starts_at<$2
      AND (ends_at IS NULL OR ends_at>$2)`,
      [client, start],
    );
    const sub = await db.query(
      "INSERT INTO subscriptions(client_id,version_id,starts_at,ends_at,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [client, version, start, end, admin],
    );
    await log("Langganan ditetapkan", sub.rows[0].id, { version_id: version });
  } else if (op === "issue") {
    if (row.status !== "active")
      throw new InputError("Aktifkan klien sebelum menerbitkan kode.");
    const code = secret("act");
    const {
      rows: [issued],
    } = await db.query(
      `INSERT INTO activation_codes(client_id,code_hash,created_by,expires_at)
      VALUES ($1,$2,$3,clock_timestamp()+$4::int*interval '1 minute') RETURNING id`,
      [client, hash(code), admin, minutes("ACTIVATION_TTL_MINUTES", 1440)],
    );
    await log("Kode diterbitkan", issued.id);
    return {
      code,
      message:
        "Salin kode sekarang untuk setup backend merchant. Kode hanya ditampilkan sekali.",
    };
  } else if (op === "revokeCode" || op === "revokeInstallation") {
    const target = id(f, "target");
    const metadata = { reason: reason(f) };
    const query =
      op === "revokeCode"
        ? "UPDATE activation_codes SET revoked_at=clock_timestamp() WHERE id=$1 AND client_id=$2 AND used_at IS NULL AND revoked_at IS NULL"
        : "UPDATE installations SET revoked_at=clock_timestamp() WHERE id=$1 AND client_id=$2 AND revoked_at IS NULL";
    if (!(await db.query(query, [target, client])).rowCount)
      throw new InputError("Data sudah berubah. Muat ulang halaman.");
    await log(
      op === "revokeCode" ? "Kode dicabut" : "Instalasi dicabut",
      target,
      metadata,
    );
  } else throw new InputError("Tindakan tidak dikenal.");
  return { message: "Perubahan tersimpan." };
}

export async function catalogChange(
  db: PoolClient,
  admin: string,
  op: string,
  f: FormData,
): Promise<Result> {
  if (op === "feature") {
    const key = field(f, "key", 80);
    const kind = field(f, "kind");
    if (
      !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(key) ||
      !["boolean", "integer"].includes(kind) ||
      (kind === "integer") !== key.startsWith("limits.")
    )
      throw new InputError(
        "Gunakan key bertitik. Awalan limits. khusus untuk kuota integer.",
      );
    await db.query(
      "INSERT INTO features(key,name,description,kind) VALUES ($1,$2,$3,$4)",
      [key, field(f, "name"), field(f, "description"), kind],
    );
    await audit(db, admin, null, "Fitur ditambahkan", key);
  } else if (op === "plan") {
    const code = field(f, "code", 64);
    if (!/^[a-z][a-z0-9_-]*$/.test(code))
      throw new InputError(
        "Kode paket harus berupa huruf kecil, angka, garis bawah, atau setrip.",
      );
    const plan = await db.query(
      "INSERT INTO plans(code,name) VALUES ($1,$2) RETURNING id",
      [code, field(f, "name")],
    );
    await audit(db, admin, null, "Paket dibuat", plan.rows[0].id);
  } else {
    const plan = id(f, "plan");
    const row = (
      await db.query("SELECT archived FROM plans WHERE id=$1 FOR UPDATE", [
        plan,
      ])
    ).rows[0];
    if (!row || row.archived)
      throw new InputError("Paket sudah tidak tersedia.");
    if (op === "archivePlan") {
      await db.query("UPDATE plans SET archived=true WHERE id=$1", [plan]);
      await audit(db, admin, null, "Paket diarsipkan", plan);
    } else if (op === "version") {
      const latest = (
        await db.query(
          "SELECT * FROM plan_versions WHERE plan_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE",
          [plan],
        )
      ).rows[0];
      if (
        (latest?.id ?? "") !== f.get("base") ||
        String(!!latest?.published_at) !== f.get("published")
      )
        throw new InputError("Versi paket telah berubah. Muat ulang katalog.");
      let version = latest?.id;
      if (!latest || latest.published_at) {
        version = (
          await db.query(
            "INSERT INTO plan_versions(plan_id,version) VALUES ($1,$2) RETURNING id",
            [plan, (latest?.version ?? 0) + 1],
          )
        ).rows[0].id;
      }
      const { rows: features } = await db.query(
        "SELECT key,kind FROM features",
      );
      for (const feature of features) {
        const raw = f.get(feature.key);
        const bool = feature.kind === "boolean";
        const quantity = raw === null || raw === "" ? 0 : Number(raw);
        if (
          !bool &&
          (!Number.isSafeInteger(quantity) ||
            quantity < 0 ||
            quantity > 2147483647)
        )
          throw new InputError("Kuota harus bilangan bulat nonnegatif.");
        await db.query(
          `INSERT INTO plan_feature_values(version_id,key,kind,bool_value,int_value) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT(version_id,key) DO UPDATE SET bool_value=excluded.bool_value,int_value=excluded.int_value`,
          [
            version,
            feature.key,
            feature.kind,
            bool ? raw === "on" : null,
            bool ? null : quantity,
          ],
        );
      }
      const publish = f.get("mode") === "publish";
      if (publish)
        await db.query(
          "UPDATE plan_versions SET published_at=clock_timestamp() WHERE id=$1",
          [version],
        );
      await audit(
        db,
        admin,
        null,
        publish ? "Versi diterbitkan" : "Draf disimpan",
        version,
      );
    } else throw new InputError("Tindakan tidak dikenal.");
  }
  return { message: "Katalog diperbarui." };
}
