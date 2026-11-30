// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { useTranslations } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button, toast } from '@point/ui';

import { renderStaff } from '../../test/render';

// add-website-management task 7.2 — AD-WEB-01 · AD-TOAST-01 · design D15: the "Saved — live on the website
// within a few seconds" toast with *View on website*, which opens the site address plus the page saved.
const open = vi.hoisted(() => vi.fn());
vi.mock('../session/navigate', () => ({ navigation: { assign: vi.fn(), open } }));
const { siteUrl, useLiveToast } = await import('./live-toast');

afterEach(() => vi.restoreAllMocks());

function Saver({ path }: Readonly<{ path?: string }>) {
  const t = useTranslations('common.action');
  const live = useLiveToast();
  return <Button onClick={() => live('https://point.test', path)}>{t('save')}</Button>;
}

describe('siteUrl', () => {
  it.each([
    ['https://point.test', '/', 'https://point.test'],
    ['https://point.test/', undefined, 'https://point.test'],
    ['https://point.test', '/branches/B3', 'https://point.test/branches/B3'],
  ])('%s + %s → %s', (origin, path, expected) => {
    expect(siteUrl(origin, path)).toBe(expected);
  });
});

describe('the live toast', () => {
  it('Scenario: Prices on — the sentence and View on website opening the site address', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    renderStaff(<Saver />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(success).toHaveBeenCalledOnce();
    const [text, action] = success.mock.calls[0] ?? [];
    expect(text).toBe('Saved — live on the website within a few seconds');
    expect(action?.label).toBe('View on website');
    action?.onPress();
    expect(open).toHaveBeenCalledWith('https://point.test');
  });

  it('a branch save opens the branch page', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    renderStaff(<Saver path="/branches/B3" />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    success.mock.calls[0]?.[1]?.onPress();
    expect(open).toHaveBeenLastCalledWith('https://point.test/branches/B3');
  });

  it('in Myanmar the same two texts', () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    renderStaff(<Saver />, { locale: 'my' });
    fireEvent.click(screen.getByRole('button'));
    expect(success.mock.calls[0]?.[0]).toBe(
      'သိမ်းပြီးပါပြီ — website မှာ စက္ကန့်ပိုင်းအတွင်း ပေါ်ပါမယ်',
    );
    expect(success.mock.calls[0]?.[1]?.label).toBe('Website မှာ ကြည့်မည်');
  });
});
