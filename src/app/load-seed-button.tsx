"use client";

// Operator-only "load seed" control (prompt 20; F1; G3). On failure the
// validation messages are announced and the previously loaded list stays
// on screen (no refresh); on success the page revalidates. 02-STANDARDS.md
// §S4: the button target is at least 24×24 px and results are announced
// via role=status / role=alert.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { loadSeed } from "./load-seed";

type LoadSeedResult = Awaited<ReturnType<typeof loadSeed>>;

export function LoadSeedButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<LoadSeedResult | null>(null);

  function onClick() {
    startTransition(async () => {
      const next = await loadSeed();
      setResult(next);
      if (next.ok) router.refresh();
    });
  }

  return (
    <div>
      <button className="btn btn-primary" type="button" onClick={onClick} disabled={pending}>
        {pending ? "Loading seed…" : "Load seed"}
      </button>
      {result !== null && !result.ok && (
        <p className="announce" role="alert">
          Seed not loaded: {result.errors.join(" ")}
        </p>
      )}
      {result !== null && result.ok && (
        <p className="announce" role="status">
          Seed loaded — {result.created} created, {result.updated} updated, {result.unchanged}{" "}
          unchanged.
        </p>
      )}
    </div>
  );
}
