"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Store, Layers3, History } from "lucide-react";
const items = [
  { path: "/", label: "Ringkasan", icon: LayoutDashboard },
  { path: "/clients", label: "Klien", icon: Store },
  { path: "/catalog", label: "Fitur & paket", icon: Layers3 },
  { path: "/audit", label: "Audit", icon: History },
];
export function Nav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Navigasi utama">
      {items.map(({ path, label, icon: Icon }) => {
        const selected =
          pathname === path ||
          (path !== "/" && pathname.startsWith(path + "/"));
        return (
          <Link
            key={path}
            href={path}
            aria-current={selected ? "page" : undefined}
          >
            <Icon size={19} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
