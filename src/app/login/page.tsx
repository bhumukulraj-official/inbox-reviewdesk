// The login page is the only public page besides health (prompt 15;
// ADR-003 consequences: no signup, no client portal, no public reply).
// S4: labelled inputs, text errors, no cognitive test; paste and password
// managers are allowed (native inputs with autocomplete, no paste blocking).
import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in · ReviewDesk",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <main id="content" className="login-screen">
      <div className="login-card">
        <h1 id="login-title">Sign in to ReviewDesk</h1>
        <p className="lede">Enter the operator credentials provisioned for this deployment.</p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
