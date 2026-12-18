import Link from "next/link";
import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { Header, Card, Empty, Tag } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
export default async function Clients({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAdmin();
  const q = String((await searchParams).q ?? "").slice(0, 200);
  const { rows } = await pool.query(
    `SELECT id,number,name,status,owner_contact FROM clients
    WHERE position(lower($1) in lower(number||' '||name))>0 ORDER BY created_at DESC`,
    [q],
  );
  return (
    <>
      <Header title="Direktori klien">
        Identitas bisnis dan status akses platform.
      </Header>
      <div className="columns wide">
        <Card title="Daftar klien">
          <form className="search">
            <input
              aria-label="Cari klien"
              name="q"
              defaultValue={q}
              placeholder="Nama bisnis atau nomor klien"
            />
            <button>Cari</button>
          </form>
          {rows.length ? (
            <ul className="records">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={"/clients/" + c.id}>
                    <div>
                      <small>{c.number}</small>
                      <strong>{c.name}</strong>
                      <span>{c.owner_contact}</span>
                    </div>
                    <Tag value={c.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              {q
                ? "Tidak ada bisnis yang cocok."
                : "Belum ada klien terdaftar."}
            </Empty>
          )}
        </Card>
        <div id="new">
          <Card title="Tambah klien">
            <ActionForm op="createClient" submit="Buat klien">
              <Field name="name" label="Nama bisnis" />
              <Field
                name="contact"
                label="Kontak owner"
                placeholder="Email atau nomor telepon"
              />
            </ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
