import type { Metadata } from "next";
import { getAdminSession } from "@/lib/admin-auth";
import { AdminPortal } from "@/components/admin/AdminPortal";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Painel Administrativo — Conservas Artesanais",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function AdminPage() {
  const session = await getAdminSession();

  return (
    <AdminPortal
      initialAuthenticated={Boolean(session)}
      initialAdminId={session?.sub ?? null}
      initialAdminEmail={session?.email ?? null}
      initialIsSuperAdmin={Boolean(session?.isSuperAdmin)}
    />
  );
}
