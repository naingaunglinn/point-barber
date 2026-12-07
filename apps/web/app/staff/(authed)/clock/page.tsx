import { PosterClockScreen } from './poster-clock-screen';

// /clock?t=<token> — the address the branch poster's QR code opens (P5-RULE-17 · AD-QR-02 · add-attendance-clock
// design D8 / D10). A signed-out visitor is sent to sign-in by proxy.ts with this address as `return_to`.
export default function ClockPosterPage() {
  return <PosterClockScreen />;
}
