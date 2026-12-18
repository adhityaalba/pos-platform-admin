import Link from "next/link";
import { PanelsTopLeft, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { pool } from "@/lib/db";

export const time = (date: Date | null) =>
  date
    ? new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Jakarta",
      }).format(date) + " WIB"
    : "—";

export function Brand() {
  return (
    <div className="brand">
      <span>
        <PanelsTopLeft size={23} />
      </span>
      Adi POS
    </div>
  );
}
export function Header({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="pagehead">
      <div>
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {action}
    </header>
  );
}
export function Card({
  title,
  children,
  link,
}: {
  title: string;
  children: ReactNode;
  link?: [string, string];
}) {
  return (
    <section className="card">
      <div className="cardhead">
        <h2>{title}</h2>
        {link && (
          <Link className="textlink" href={link[0]}>
            {link[1]} <ArrowUpRight size={15} />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Tag({ value }: { value: string }) {
  const labels: Record<string, string> = {
    active: "Aktif",
    archived: "Diarsipkan",
    suspended: "Ditangguhkan",
    pending: "Menunggu",
    used: "Terpakai",
    revoked: "Dicabut",
    expired: "Kedaluwarsa",
    ready: "Siap dipakai",
    draft: "Draf",
    published: "Terbit",
  };
  return <span className={"tag " + value}>{labels[value] ?? value}</span>;
}
export async function Audit({
  client,
  limit = 100,
}: {
  client?: string;
  limit?: number;
}) {
  const { rows } = await pool.query(
    `SELECT l.*,a.email,c.name FROM audit_logs l LEFT JOIN admin_users a ON a.id=l.admin_id
    LEFT JOIN clients c ON c.id=l.client_id WHERE ($1::uuid IS NULL OR l.client_id=$1)
    ORDER BY l.id DESC LIMIT $2`,
    [client ?? null, limit],
  );
  if (!rows.length) return <Empty>Belum ada aktivitas tercatat.</Empty>;
  return (
    <ol className="timeline">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="linehead">
            <strong>{r.action}</strong>
            <small>{time(r.occurred_at)}</small>
          </div>
          <span>
            {r.email ?? "Backend merchant"}
            {r.name && (
              <>
                {" "}
                · <Link href={"/clients/" + r.client_id}>{r.name}</Link>
              </>
            )}
          </span>
          <details>
            <summary>Rincian aktivitas</summary>
            <div className="mono">Target {r.metadata.key ?? r.target_id}</div>
            {r.metadata.reason && <p>Alasan · {r.metadata.reason}</p>}
            {r.metadata.version_id && (
              <div className="mono">Versi {r.metadata.version_id}</div>
            )}
          </details>
        </li>
      ))}
    </ol>
  );
}
