// The phone with a wrong date (add-shared-ui-components design D10 · add-attendance-clock group 7): shared by the
// catalogue specs and the clock spec.

/**
 * Runs in the page before its scripts: the device clock reads `target` and runs on from there. Not
 * Playwright's `page.clock` — its Date stand-in builds plain dates, so a subclass of Date (`TZDate` of
 * @date-fns/tz) loses its methods there, which a phone with a wrong date never does. Here the
 * constructor builds with `new.target`, so subclasses keep working; timers are untouched.
 */
export function shiftDeviceClock(target: number): void {
  const NativeDate = Date;
  const offset = target - NativeDate.now();
  const now = () => NativeDate.now() + offset;
  function DeviceDate(this: unknown, ...args: unknown[]): unknown {
    if (new.target === undefined) return new NativeDate(now()).toString();
    return Reflect.construct(NativeDate, args.length === 0 ? [now()] : args, new.target);
  }
  Object.setPrototypeOf(DeviceDate, NativeDate);
  Object.defineProperty(DeviceDate, 'prototype', { value: NativeDate.prototype });
  Object.defineProperty(DeviceDate, 'now', { value: now });
  Object.defineProperty(globalThis, 'Date', { value: DeviceDate });
}
