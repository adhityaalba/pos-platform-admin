import Link from "next/link";
import { Store, Timer, MonitorCheck, RefreshCw, Plus } from "lucide-react";
import { Header, Card, Audit, Empty, time } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";
export default async function Dashboard() {
  await requireAdmin();
  const {
    rows: [data],
  } = await pool.query(`SELECT (SELECT count(*) FROM clients) AS total,
    (SELECT count(*) FROM clients c WHERE status='active' AND NOT EXISTS
      (SELECT 1 FROM installations i WHERE i.client_id=c.id AND revoked_at IS NULL)) AS pending,
    (SELECT count(*) FROM installations WHERE revoked_at IS NULL) AS active,
    (SELECT max(last_seen_at) FROM installations) AS sync`);
  const waiting = (
    await pool.query(`SELECT id,name,number FROM clients c WHERE status='active' AND NOT EXISTS
    (SELECT 1 FROM installations i WHERE i.client_id=c.id AND revoked_at IS NULL) ORDER BY created_at LIMIT 6`)
  ).rows;
  return (
    <>
      <Header
        title="Ringkasan platform"
        action={
          <Link className="button" href="/clients#new">
            <Plus size={17} />
            Tambah klien
          </Link>
        }
      >
        {new Intl.DateTimeFormat("id-ID", {
          dateStyle: "full",
          timeZone: "Asia/Jakarta",
        }).format(new Date())}
      </Header>
      <section className="metrics">
        {[
          { label: "Total klien", value: data.total, icon: Store },
          { label: "Menunggu aktivasi", value: data.pending, icon: Timer },
          { label: "Instalasi aktif", value: data.active, icon: MonitorCheck },
          {
            label: "Sinkronisasi terakhir",
            value: data.sync ? time(data.sync) : "Belum ada",
            icon: RefreshCw,
          },
        ].map(({ label, value, icon: Icon }, i) => (
          <div key={label} className={"metric m" + i}>
            <Icon size={21} />
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      <div className="columns">
        <Card title="Menunggu aktivasi" link={["/clients", "Semua klien"]}>
          {waiting.length ? (
            <ul className="records">
              {waiting.map((c) => (
                <li key={c.id}>
                  <Link href={"/clients/" + c.id}>
                    <strong>{c.name}</strong>
                    <small>{c.number}</small>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Tidak ada klien yang menunggu aktivasi.</Empty>
          )}
        </Card>
        <Card title="Aktivitas terakhir" link={["/audit", "Buka audit"]}>
          <Audit limit={5} />
        </Card>
      </div>
    </>
  );
}
