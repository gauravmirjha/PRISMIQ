"use client";

import { startTransition, useActionState, type ComponentProps, type ReactNode } from "react";
import type { FormState } from "@/lib/actions";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

/** Submits a server action and keeps what was typed when something is wrong. */
export function ActionForm({
  action, children, className, foot,
}: {
  action: Action;
  className?: string;
  children?: ReactNode | ((state: FormState) => ReactNode);
  foot: (pending: boolean, state: FormState) => ReactNode;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  return (
    <form
      className={className}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter);
        startTransition(() => dispatch(data));
      }}
    >
      {typeof children === "function" ? children(state) : children}
      {state.error && <p role="alert" className="rounded-control bg-alert-soft px-3 py-2 text-alert">{state.error}</p>}
      {foot(pending, state)}
    </form>
  );
}

export function Field({
  label, hint, error, name, rows, ...rest
}: { label: string; hint?: string; error?: string; name: string; rows?: number } & Omit<ComponentProps<"input">, "name">) {
  const described = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(" ") || undefined;
  const shared = { id: name, name, className: "field", "aria-invalid": error ? true : undefined, "aria-describedby": described };
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={name} className="font-[580]">{label}</label>
      {hint && <p id={`${name}-hint`} className="-mt-1 text-[13.5px] text-graphite">{hint}</p>}
      {rows ? (
        <textarea {...shared} rows={rows} defaultValue={rest.defaultValue} readOnly={rest.readOnly} />
      ) : (
        <input {...shared} {...rest} />
      )}
      {error && <p id={`${name}-error`} className="text-[13.5px] text-alert">{error}</p>}
    </div>
  );
}
