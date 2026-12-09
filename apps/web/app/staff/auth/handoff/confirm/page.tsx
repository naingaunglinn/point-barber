import { ConfirmScreen } from './confirm-screen';

// `/auth/handoff/confirm?device=…` on the staff host (owner A+B, 08/Dec/2026 — ADR-005 Amendment ·
// P1.AUTH.04 / 07): the page the browser sheet of the installed iPhone app lands on after Google, open
// without a session (it is below `/auth/handoff` in the open paths of `resolve-route.ts`). `device` is
// the label of this browser, written by the API; the page shows it as text only.
type Props = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function ConfirmPage({ searchParams }: Props) {
  const { device } = await searchParams;
  return <ConfirmScreen device={Array.isArray(device) ? device[0] : device} />;
}
