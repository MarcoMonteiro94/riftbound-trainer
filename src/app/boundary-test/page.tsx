import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth/guard";
import { BoundaryBoom } from "./boundary-boom";

export const metadata = { title: "Boundary check · Riftbound Trainer" };

// Só existe com NEXT_PUBLIC_E2E=1, como /dev/table; lida a flag por requisição.
export const dynamic = "force-dynamic";

/** E2E hook: throws during a client render so `error.tsx` is exercised. */
export default async function BoundaryTestPage() {
  await requirePageUser("/boundary-test");
  if (process.env.NEXT_PUBLIC_E2E !== "1") notFound();
  return <BoundaryBoom />;
}
