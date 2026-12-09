import {
  CaptchaVerifier,
  type CaptchaResult,
} from '../../src/modules/booking/public/captcha-verifier.js';

// add-public-booking-modal design D3 · D8 — the test double of the bot check: `cf-ok…` is accepted, `cf-slow` is "no
// answer" (the real verifier's 3-second timeout is its own unit test) and anything else, `cf-bad` included, is refused.
// It records every token it was asked to verify.
export class FakeCaptcha extends CaptchaVerifier {
  readonly calls: string[] = [];
  override verify(token: string): Promise<CaptchaResult> {
    this.calls.push(token);
    if (token.startsWith('cf-ok')) return Promise.resolve('ok');
    if (token === 'cf-slow') return Promise.resolve('unavailable');
    return Promise.resolve('failed');
  }
}
