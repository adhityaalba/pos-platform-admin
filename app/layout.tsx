import "./style.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Adi POS · Administrasi platform",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
