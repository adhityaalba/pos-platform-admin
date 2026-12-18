import { Header, Card, Audit } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
export default async function History() {
  await requireAdmin();
  return (
    <>
      <Header title="Audit platform">
        100 aktivitas terbaru dari admin dan instalasi merchant.
      </Header>
      <Card title="Riwayat aktivitas">
        <Audit />
      </Card>
    </>
  );
}
