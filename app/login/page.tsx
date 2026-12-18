import { Brand } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { KeyRound } from "lucide-react";

export default function Login() {
  return (
    <main className="login">
      <section className="loginpanel">
        <Brand />
        <div className="loginintro">
          <KeyRound size={30} />
          <h1>Masuk ke panel</h1>
          <p>Gunakan akun superadmin platform Anda.</p>
        </div>
        <ActionForm op="login" submit="Masuk">
          <Field label="Email admin atau username" name="email" />
          <Field label="Kata sandi" name="password" type="password" />
        </ActionForm>
      </section>
    </main>
  );
}
