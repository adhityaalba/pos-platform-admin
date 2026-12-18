"use client";
import { useActionState, useState, type ReactNode } from "react";
import { change } from "@/app/actions";
import { login } from "@/app/login/actions";
import type { Result } from "@/lib/admin";

type Props = {
  op: string;
  children?: ReactNode;
  submit: string;
  hidden?: Record<string, string>;
  confirm?: string;
  danger?: boolean;
};
export function ActionForm({
  op,
  children,
  submit,
  hidden,
  confirm,
  danger,
}: Props) {
  const [state, action, pending] = useActionState<Result, FormData>(
    op === "login" ? login : change.bind(null, op),
    {},
  );
  const [dismissed, setDismissed] = useState<string>();
  return (
    <form
      action={action}
      className="fields"
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <button disabled={pending} className={danger ? "danger" : ""}>
        {pending ? "Memproses…" : submit}
      </button>
      {state.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      {state.message && (!state.code || state.code !== dismissed) && (
        <div role="status" className="notice">
          {state.message}
          {state.code && (
            <>
              <code data-testid="issued-code">{state.code}</code>
              <button
                type="button"
                className="quiet"
                onClick={() => setDismissed(state.code)}
              >
                Saya sudah menyalin kode
              </button>
            </>
          )}
        </div>
      )}
    </form>
  );
}

export function Field({
  label,
  name,
  type = "text",
  required = true,
  value,
  placeholder,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  value?: string;
  placeholder?: string;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        name={name}
        required={required}
        defaultValue={value}
        placeholder={placeholder}
        maxLength={type === "password" ? 256 : 200}
        autoComplete={
          type === "password"
            ? "current-password"
            : type === "email"
              ? "email"
              : undefined
        }
      />
    </label>
  );
}
