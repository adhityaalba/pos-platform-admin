import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { Header, Card, Tag, Empty, time, Audit } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";

export default async function ClientDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) notFound();
  const client = (await pool.query("SELECT * FROM clients WHERE id=$1", [id]))
    .rows[0];
  if (!client) notFound();
  const [subs, offers, codes, installations] = await Promise.all([
    pool.query(
      `SELECT s.*,v.version,p.name,tstzrange(s.starts_at,s.ends_at,'[)') @> now() AS current FROM subscriptions s
      JOIN plan_versions v ON v.id=s.version_id JOIN plans p ON p.id=v.plan_id WHERE client_id=$1 ORDER BY starts_at DESC`,
      [id],
    ),
    pool.query(`SELECT v.id,v.version,p.name FROM plan_versions v JOIN plans p ON p.id=v.plan_id
      WHERE v.published_at IS NOT NULL AND NOT p.archived ORDER BY p.name,v.version DESC`),
    pool.query(
      `SELECT id,expires_at,CASE WHEN used_at IS NOT NULL THEN 'used' WHEN revoked_at IS NOT NULL THEN 'revoked'
      WHEN expires_at<=now() THEN 'expired' ELSE 'ready' END AS state FROM activation_codes WHERE client_id=$1 ORDER BY created_at DESC`,
      [id],
    ),
    pool.query(
      "SELECT id,app_version,activated_at,last_seen_at,revoked_at FROM installations WHERE client_id=$1 ORDER BY activated_at DESC",
      [id],
    ),
  ]);
  const hidden = { client: id };
  return (
    <>
      <Link href="/clients" className="back">
        <ChevronLeft size={15} />
        Direktori klien
      </Link>
      <Header title={client.name} action={<Tag value={client.status} />}>
        {client.number} · {client.owner_contact}
      </Header>
      <div className="columns wide">
        <div className="stack">
          <Card title="Langganan">
            {subs.rowCount ? (
              <ul className="records">
                {subs.rows.map((s) => (
                  <li key={s.id}>
                    <div className="linehead">
                      <strong>
                        {s.name} · v{s.version}
                      </strong>
                      {s.current && <Tag value="active" />}
                    </div>
                    <small>
                      {time(s.starts_at)} hingga{" "}
                      {s.ends_at ? time(s.ends_at) : "tanpa batas waktu"}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Belum ada langganan.</Empty>
            )}
            {client.status !== "archived" &&
              (offers.rowCount ? (
                <details open={!subs.rowCount}>
                  <summary>Tetapkan atau ganti paket</summary>
                  <ActionForm
                    op="subscribe"
                    submit="Tetapkan paket"
                    hidden={hidden}
                  >
                    <label>
                      Versi paket
                      <select name="version">
                        {offers.rows.map((v) => (
                          <option value={v.id} key={v.id}>
                            {v.name} · v{v.version}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Field
                      label="Mulai (WIB, kosong = sekarang)"
                      name="start"
                      type="datetime-local"
                      required={false}
                    />
                    <Field
                      label="Akhir (WIB, opsional)"
                      name="end"
                      type="datetime-local"
                      required={false}
                    />
                  </ActionForm>
                </details>
              ) : (
                <Link className="textlink" href="/catalog">
                  Terbitkan paket di katalog →
                </Link>
              ))}
          </Card>
          <Card title="Instalasi merchant">
            {!installations.rowCount && (
              <Empty>Belum ada server merchant yang diaktifkan.</Empty>
            )}
            {installations.rows.map((i) => (
              <article key={i.id} className="item">
                <div className="linehead">
                  <strong>Merchant {i.app_version}</strong>
                  <Tag value={i.revoked_at ? "revoked" : "active"} />
                </div>
                <code>{i.id}</code>
                <dl>
                  <dt>Diaktifkan</dt>
                  <dd>{time(i.activated_at)}</dd>
                  <dt>Sinkronisasi</dt>
                  <dd>{time(i.last_seen_at)}</dd>
                  {i.revoked_at && (
                    <>
                      <dt>Dicabut</dt>
                      <dd>{time(i.revoked_at)}</dd>
                    </>
                  )}
                </dl>
                {!i.revoked_at && (
                  <details>
                    <summary>Cabut instalasi</summary>
                    <ActionForm
                      op="revokeInstallation"
                      hidden={{ ...hidden, target: i.id }}
                      submit="Cabut instalasi aktif"
                      danger
                      confirm="Cabut instalasi aktif? Token server ini akan ditolak saat sinkronisasi berikutnya."
                    >
                      <Field label="Alasan pencabutan" name="reason" />
                    </ActionForm>
                  </details>
                )}
              </article>
            ))}
          </Card>
          <Card title="Kode aktivasi">
            {client.status === "active" && (
              <ActionForm op="issue" hidden={hidden} submit="Terbitkan kode" />
            )}
            {!codes.rowCount && <Empty>Belum ada kode aktivasi.</Empty>}
            {codes.rows.map((c) => (
              <article className="item" key={c.id}>
                <div className="linehead">
                  <strong>Kode {c.id.slice(0, 8)}</strong>
                  <Tag value={c.state} />
                </div>
                <small>Kedaluwarsa {time(c.expires_at)}</small>
                {c.state === "ready" && (
                  <details>
                    <summary>Cabut kode</summary>
                    <ActionForm
                      op="revokeCode"
                      hidden={{ ...hidden, target: c.id }}
                      danger
                      submit="Cabut kode aktivasi"
                    >
                      <Field label="Alasan pencabutan" name="reason" />
                    </ActionForm>
                  </details>
                )}
              </article>
            ))}
          </Card>
        </div>
        <div className="stack">
          <Card title="Profil bisnis">
            <dl>
              <dt>Nomor klien</dt>
              <dd>{client.number}</dd>
              <dt>ID permanen</dt>
              <dd className="mono">{id}</dd>
              <dt>Kontak owner</dt>
              <dd>{client.owner_contact}</dd>
            </dl>
            <details>
              <summary>Ubah kontak</summary>
              <ActionForm op="contact" hidden={hidden} submit="Simpan kontak">
                <Field
                  name="contact"
                  label="Kontak owner"
                  value={client.owner_contact}
                />
              </ActionForm>
            </details>
            {client.status !== "archived" && (
              <details>
                <summary>Kelola status klien</summary>
                {client.status === "active" ? (
                  <ActionForm
                    op="status"
                    hidden={{ ...hidden, status: "suspended" }}
                    submit="Tangguhkan klien"
                    danger
                  >
                    <Field name="reason" label="Alasan penangguhan" />
                  </ActionForm>
                ) : (
                  <ActionForm
                    op="status"
                    hidden={{ ...hidden, status: "active" }}
                    submit="Aktifkan kembali"
                  />
                )}
                <ActionForm
                  op="status"
                  hidden={{ ...hidden, status: "archived" }}
                  danger
                  confirm="Arsipkan klien ini secara permanen?"
                  submit="Arsipkan klien"
                />
              </details>
            )}
          </Card>
          <Card title="Aktivitas klien">
            <Audit client={id} />
          </Card>
        </div>
      </div>
    </>
  );
}
