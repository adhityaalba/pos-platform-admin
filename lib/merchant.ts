import { createHmac } from "node:crypto";
import type { PoolClient } from "pg";
import { transaction, audit } from "./db";
import { secret, hash, minutes } from "./secrets";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const invalidCode = () =>
  new ApiError(
    400,
    "INVALID_ACTIVATION_CODE",
    "Kode tidak valid, kedaluwarsa, dicabut, atau sudah dipakai.",
  );
const invalidToken = () =>
  new ApiError(
    401,
    "INVALID_INSTALLATION_TOKEN",
    "Token instalasi tidak valid atau sudah dicabut.",
  );

export function appVersion(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(value)
  )
    throw new ApiError(400, "INVALID_REQUEST", "Versi aplikasi tidak valid.");
  return value;
}

async function lockClient(db: PoolClient, id: string) {
  const { rows } = await db.query(
    "SELECT id,name,number,owner_contact,status FROM clients WHERE id=$1 FOR UPDATE",
    [id],
  );
  return rows[0] as {
    id: string;
    name: string;
    number: string;
    owner_contact: string;
    status: string;
  };
}

async function entitlements(
  db: PoolClient,
  client: { id: string; status: string },
  installation: string,
  at: Date,
) {
  const { rows } = await db.query(
    `SELECT s.version_id,s.ends_at,v.version,p.code
    FROM subscriptions s JOIN plan_versions v ON v.id=s.version_id JOIN plans p ON p.id=v.plan_id
    WHERE client_id=$1 AND tstzrange(starts_at,ends_at,'[)') @> $2::timestamptz`,
    [client.id, at],
  );
  const sub = rows[0];
  let status = client.status;
  if (status === "active" && !sub) {
    const past = await db.query(
      "SELECT 1 FROM subscriptions WHERE client_id=$1 AND ends_at <= $2 LIMIT 1",
      [client.id, at],
    );
    status = past.rowCount ? "expired" : "no_subscription";
  }
  const active = status === "active";
  const rights = await db.query(
    `SELECT f.key,f.kind,v.bool_value,v.int_value FROM features f
    LEFT JOIN plan_feature_values v ON v.key=f.key AND v.version_id=$1`,
    [active ? sub.version_id : null],
  );
  const features: Record<string, boolean> = {};
  const limits: Record<string, number> = Object.create(null);
  for (const row of rights.rows) {
    if (row.kind === "boolean") features[row.key] = row.bool_value ?? false;
    else limits[row.key.slice("limits.".length)] = row.int_value ?? 0;
  }
  const refresh = at.getTime() + minutes("REFRESH_MINUTES", 15) * 60000;
  const until = active
    ? Math.min(
        at.getTime() + minutes("OFFLINE_MINUTES", 1440) * 60000,
        sub.ends_at?.getTime() ?? Infinity,
      )
    : at.getTime();
  return {
    client_id: client.id,
    installation_id: installation,
    access_status: status,
    plan: active ? { code: sub.code, version: sub.version } : null,
    features,
    limits,
    refresh_after: new Date(
      active ? Math.min(refresh, until) : refresh,
    ).toISOString(),
    valid_until: new Date(until).toISOString(),
  };
}

export async function activate(
  code: unknown,
  version: string,
  expectedClient?: unknown,
  ownerEmail?: unknown,
  requestKey?: unknown,
) {
  if (typeof code !== "string" || !/^act_[\w-]{43}$/.test(code))
    throw invalidCode();
  return transaction(async (db) => {
    const candidate = (
      await db.query(
        "SELECT id,client_id FROM activation_codes WHERE code_hash=$1",
        [hash(code)],
      )
    ).rows[0];
    if (!candidate) throw invalidCode();
    const client = await lockClient(db, candidate.client_id);
    if (expectedClient !== undefined && expectedClient !== client.id)
      throw invalidCode();
    // Shared-portal retries must prove both the invitation and the backend's retry secret.
    let retryToken: string | undefined;
    if (requestKey !== undefined || ownerEmail !== undefined) {
      if (
        typeof requestKey !== "string" ||
        !/^[a-f0-9]{64}$/.test(requestKey) ||
        typeof ownerEmail !== "string" ||
        ownerEmail.trim().toLowerCase() !==
          client.owner_contact.trim().toLowerCase()
      )
        throw invalidCode();
      retryToken =
        "ins_" +
        createHmac("sha256", requestKey).update(code).digest("base64url");
      const {
        rows: [prior],
      } = await db.query(
        "SELECT id FROM installations WHERE activation_code_id=$1 AND token_hash=$2 AND revoked_at IS NULL",
        [candidate.id, hash(retryToken)],
      );
      if (prior) {
        const rights = await entitlements(db, client, prior.id, new Date());
        if (rights.access_status !== "active")
          throw new ApiError(
            403,
            "CLIENT_ACCESS_DENIED",
            "Langganan tidak aktif.",
          );
        return {
          client_id: client.id,
          client_code: client.number,
          business_name: client.name,
          installation_id: prior.id,
          installation_token: retryToken,
          entitlements: rights,
        };
      }
    }
    const {
      rows: [clock],
    } = await db.query("SELECT clock_timestamp() AS at");
    const consumed = await db.query(
      `UPDATE activation_codes SET used_at=$2 WHERE id=$1
      AND used_at IS NULL AND revoked_at IS NULL AND expires_at>$2 RETURNING id`,
      [candidate.id, clock.at],
    );
    if (!consumed.rowCount) throw invalidCode();
    const id = crypto.randomUUID();
    const rights = await entitlements(db, client, id, clock.at);
    if (rights.access_status !== "active")
      throw new ApiError(
        403,
        "CLIENT_ACCESS_DENIED",
        "Periksa status klien dan langganan dengan admin.",
      );
    const existing = await db.query(
      "SELECT 1 FROM installations WHERE client_id=$1 AND revoked_at IS NULL",
      [client.id],
    );
    if (existing.rowCount)
      throw new ApiError(
        409,
        "INSTALLATION_EXISTS",
        "Admin perlu mencabut instalasi aktif sebelum pindah server.",
      );
    const token = retryToken ?? secret("ins");
    await db.query(
      `INSERT INTO installations(id,client_id,activation_code_id,token_hash,app_version,activated_at)
      VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, client.id, candidate.id, hash(token), version, clock.at],
    );
    await audit(db, null, client.id, "Instalasi diaktifkan", id);
    return {
      client_id: client.id,
      client_code: client.number,
      business_name: client.name,
      installation_id: id,
      installation_token: token,
      entitlements: rights,
    };
  });
}

export async function synchronize(
  header: string | null,
  version: string | null,
) {
  const token = header?.match(/^Bearer (ins_[\w-]{43})$/i)?.[1];
  if (!token) throw invalidToken();
  return transaction(async (db) => {
    const installation = (
      await db.query(
        "SELECT id,client_id FROM installations WHERE token_hash=$1 AND revoked_at IS NULL",
        [hash(token)],
      )
    ).rows[0];
    if (!installation) throw invalidToken();
    const client = await lockClient(db, installation.client_id);
    const updated = await db.query(
      `UPDATE installations SET last_seen_at=clock_timestamp(),
      app_version=coalesce($2,app_version) WHERE id=$1 AND revoked_at IS NULL RETURNING last_seen_at`,
      [installation.id, version === null ? null : appVersion(version)],
    );
    if (!updated.rowCount) throw invalidToken();
    return entitlements(
      db,
      client,
      installation.id,
      updated.rows[0].last_seen_at,
    );
  });
}
