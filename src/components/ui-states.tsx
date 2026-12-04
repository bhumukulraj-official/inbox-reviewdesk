// Shared UI state components (prompt 38; 02-STANDARDS.md §S4/§S12). One
// set of loading, empty, error and permission blocks used by every
// screen, plus a status badge that is text-plus-symbol (never colour
// only). State blocks reserve their space so loading → content causes no
// layout shift (§S12). All text is React-rendered (escaped); no
// dangerouslySetInnerHTML anywhere (§S1).
import type { ReactNode } from "react";

export function StateBlock({
  kind,
  title,
  children,
}: {
  kind: "loading" | "empty" | "error" | "permission";
  title: string;
  children?: ReactNode;
}) {
  // role=status for neutral states, role=alert for errors (§S4: outcome
  // announced). min-height reserves space — no layout shift on resolve.
  const role = kind === "error" ? "alert" : "status";
  return (
    <div role={role} className="state-block" style={{ minHeight: "4.5rem", padding: "0.75rem 0" }}>
      <p>
        <strong>{title}</strong>
      </p>
      {children}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return <StateBlock kind="loading" title={label} />;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <StateBlock kind="empty" title={title}>
      {children}
    </StateBlock>
  );
}

export function ErrorState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <StateBlock kind="error" title={title}>
      {children}
    </StateBlock>
  );
}

export function PermissionState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <StateBlock kind="permission" title={title}>
      {children}
    </StateBlock>
  );
}

// Status label: text plus a symbol, never colour only (§S4). The symbol
// is part of the text so screen readers announce it consistently.
export function StatusBadge({
  status,
}: {
  status: "Received" | "Unanswered" | "Answered" | "Drafted" | "Posted" | "Unposted";
}) {
  const symbol =
    status === "Answered" || status === "Posted"
      ? "✓"
      : status === "Unposted"
        ? "↩"
        : status === "Drafted"
          ? "✎"
          : "•";
  return (
    <span className="status-badge">
      <span aria-hidden="true">{symbol}</span> {status}
    </span>
  );
}
