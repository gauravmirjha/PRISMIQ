"use client";

import Link from "next/link";
import { signInAction, signUpAction } from "@/lib/actions";
import { ActionForm, Field } from "./form";

export function SignInForm() {
  return (
    <ActionForm
      action={signInAction}
      className="grid gap-5"
      foot={(pending) => (
        <>
          <button className="button" data-kind="primary" disabled={pending}>{pending ? "Signing in" : "Sign in"}</button>
          <p className="text-graphite">New here? <Link href="/sign-up" className="link text-ink">Create an account</Link></p>
        </>
      )}
    >
      <Field label="Email" name="email" type="email" autoComplete="email" />
      <Field label="Password" name="password" type="password" autoComplete="current-password" />
    </ActionForm>
  );
}

export function SignUpForm() {
  return (
    <ActionForm
      action={signUpAction}
      className="grid gap-5"
      foot={(pending) => (
        <>
          <button className="button" data-kind="primary" disabled={pending}>{pending ? "Creating account" : "Create account"}</button>
          <p className="text-graphite">Already have one? <Link href="/sign-in" className="link text-ink">Sign in</Link></p>
        </>
      )}
    >
      {(state) => (
        <>
          <Field label="Your name" name="name" autoComplete="name" error={state.fields?.name} />
          <Field label="Email" name="email" type="email" autoComplete="email" error={state.fields?.email} />
          <Field label="Password" hint="At least 10 characters" name="password" type="password" autoComplete="new-password" error={state.fields?.password} />
        </>
      )}
    </ActionForm>
  );
}
