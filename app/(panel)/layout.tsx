import { requireAdmin } from "@/lib/auth";
import { logout } from "@/app/login/actions";
import { Brand } from "@/components/ui";
import { Nav } from "@/components/nav";
import { LogOut } from "lucide-react";
export const dynamic = "force-dynamic";
export default async function Panel({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireAdmin();
  return (
    <div className="shell">
      <aside>
        <Brand />
        <span className="sidecaption">Administrasi platform</span>
        <Nav />
        <div className="account">
          <strong>Superadmin</strong>
          <small>{admin.email}</small>
          <form action={logout}>
            <button className="out">
              <LogOut size={15} /> Keluar
            </button>
          </form>
        </div>
      </aside>
      <main className="workspace">{children}</main>
    </div>
  );
}
