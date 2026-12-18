import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { Card, Header, Tag, Empty } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
export default async function Catalog() {
  await requireAdmin();
  const [features, plans, versions] = await Promise.all([
    pool.query("SELECT * FROM features ORDER BY kind,key"),
    pool.query("SELECT * FROM plans ORDER BY archived,name"),
    pool.query(`SELECT v.*,COALESCE(jsonb_object_agg(f.key,coalesce(to_jsonb(f.bool_value),to_jsonb(f.int_value))) FILTER (WHERE f.key IS NOT NULL),'{}') AS rights
      FROM plan_versions v LEFT JOIN plan_feature_values f ON f.version_id=v.id GROUP BY v.id ORDER BY version DESC`),
  ]);
  return (
    <>
      <Header title="Fitur & paket">
        Susun penawaran dan terbitkan versi yang dapat dipilih untuk langganan.
      </Header>
      <div className="columns wide">
        <div className="stack">
          <Card title="Paket platform">
            {!plans.rowCount && (
              <Empty>
                Belum ada paket. Buat paket pertama untuk menyusun hak aksesnya.
              </Empty>
            )}
            {plans.rows.map((plan) => {
              const all = versions.rows.filter((v) => v.plan_id === plan.id);
              const latest = all[0];
              return (
                <article className="offer" key={plan.id}>
                  <div className="linehead">
                    <div>
                      <small className="mono">{plan.code}</small>
                      <h3>{plan.name}</h3>
                    </div>
                    <Tag value={plan.archived ? "archived" : "active"} />
                  </div>
                  {all.length > 0 && (
                    <details>
                      <summary>Riwayat versi ({all.length})</summary>
                      {all.map((v) => (
                        <div className="versionrow" key={v.id}>
                          <strong>v{v.version}</strong>{" "}
                          <Tag value={v.published_at ? "published" : "draft"} />
                          <p>
                            {features.rows
                              .map(
                                (f) =>
                                  f.name +
                                  " · " +
                                  (f.kind === "integer"
                                    ? (v.rights[f.key] ?? 0)
                                    : v.rights[f.key]
                                      ? "Ya"
                                      : "Tidak"),
                              )
                              .join(" / ")}
                          </p>
                        </div>
                      ))}
                    </details>
                  )}
                  {!plan.archived && (
                    <>
                      <details open={!latest || !latest.published_at}>
                        <summary>
                          Susun versi{" "}
                          {latest
                            ? latest.version + (latest.published_at ? 1 : 0)
                            : 1}
                        </summary>
                        <ActionForm
                          key={latest?.id + "-" + !!latest?.published_at}
                          op="version"
                          submit="Simpan versi"
                          hidden={{
                            plan: plan.id,
                            base: latest?.id ?? "",
                            published: String(!!latest?.published_at),
                          }}
                        >
                          {features.rows.map((f) =>
                            f.kind === "boolean" ? (
                              <label className="check" key={f.key}>
                                <input
                                  type="checkbox"
                                  name={f.key}
                                  defaultChecked={
                                    latest?.rights[f.key] === true
                                  }
                                />
                                {f.name}
                              </label>
                            ) : (
                              <label key={f.key}>
                                {f.name}
                                <input
                                  name={f.key}
                                  type="number"
                                  required
                                  min="0"
                                  max="2147483647"
                                  step="1"
                                  defaultValue={latest?.rights[f.key] ?? 0}
                                />
                              </label>
                            ),
                          )}
                          <small>
                            Batas terminal dihitung untuk seluruh bisnis. Key
                            baru berlaku pada versi merchant yang mendukungnya.
                          </small>
                          <label>
                            Penyimpanan
                            <select name="mode">
                              <option value="draft">Simpan sebagai draf</option>
                              <option value="publish">
                                Terbitkan versi tetap
                              </option>
                            </select>
                          </label>
                        </ActionForm>
                      </details>
                      <details>
                        <summary>Arsipkan paket</summary>
                        <ActionForm
                          op="archivePlan"
                          hidden={{ plan: plan.id }}
                          submit="Arsipkan paket"
                          danger
                          confirm="Arsipkan paket dari penawaran baru? Langganan yang ada tetap berlaku."
                        />
                      </details>
                    </>
                  )}
                </article>
              );
            })}
          </Card>
          <Card title="Katalog fitur">
            <ul className="records">
              {features.rows.map((f) => (
                <li key={f.key}>
                  <div className="linehead">
                    <strong>{f.name}</strong>
                    <code>{f.key}</code>
                  </div>
                  <p>
                    {f.description} ·{" "}
                    {f.kind === "integer"
                      ? "Kuota bilangan bulat"
                      : "Ya / Tidak"}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="stack">
          <Card title="Tambah paket">
            <ActionForm op="plan" submit="Buat paket">
              <Field name="name" label="Nama paket" />
              <Field name="code" label="Kode paket" placeholder="pro" />
            </ActionForm>
          </Card>
          <Card title="Tambah fitur">
            <ActionForm op="feature" submit="Simpan fitur">
              <Field name="key" label="Key stabil" placeholder="sales.qris" />
              <Field name="name" label="Nama fitur" />
              <Field name="description" label="Deskripsi" />
              <label>
                Tipe nilai
                <select name="kind">
                  <option value="boolean">Boolean · Ya / Tidak</option>
                  <option value="integer">Integer · Kuota</option>
                </select>
              </label>
              <small>
                Gunakan awalan limits. untuk kuota. Key baru hanya berlaku pada
                merchant yang mendukungnya.
              </small>
            </ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
