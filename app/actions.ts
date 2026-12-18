"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { transaction } from "@/lib/db";
import {
  catalogChange,
  clientChange,
  InputError,
  type Result,
} from "@/lib/admin";

export async function change(
  op: string,
  _: Result,
  data: FormData,
): Promise<Result> {
  const admin = await requireAdmin();
  let result: Result;
  try {
    const run = ["feature", "plan", "archivePlan", "version"].includes(op)
      ? catalogChange
      : clientChange;
    result = await transaction((db) => run(db, admin.id, op, data));
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (e instanceof InputError) return { error: e.message };
    if (code === "23505")
      return { error: "Identitas tersebut sudah digunakan." };
    if (code === "23P01")
      return {
        error:
          "Periode bertumpang tindih dengan langganan lain. Periksa jadwal klien.",
      };
    return { error: "Perubahan gagal disimpan. Muat ulang lalu ulangi." };
  }
  revalidatePath("/", "layout");
  if (result.href) redirect(result.href);
  return result;
}
