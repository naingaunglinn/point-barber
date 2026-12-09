// The action of a row as its code in a monospace chip (add-audit-log-screen AL3 ★): `branch.update`, `UPDATE`.
export function AuditActionCode({ action }: Readonly<{ action: string }>) {
  return (
    <code className="inline-block max-w-full break-all rounded-md bg-muted px-2 py-0.5 font-mono text-sm">
      {action}
    </code>
  );
}
