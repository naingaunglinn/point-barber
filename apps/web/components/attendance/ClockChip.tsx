'use client';

import { Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { todayMmt } from '@point/shared';
import { Button, useGuardedRouter, useNow } from '@point/ui';

import { useAttendanceRealtime } from '../../lib/attendance/attendance-map';
import { useClockMessages } from '../../lib/attendance/clock-messages';
import { useAttendanceStatus } from '../../lib/attendance/queries';

// The clock-in chip under the Today app bar (AD-TODAY-01 item 2 · AD-ATT-01 · add-attendance-clock design
// D10): "Clocked in 9:02 AM · Point 3.0" for an open record of today, which opens *Me › Clock in/out*, or a
// **Clock in** button that starts the clock-in there; nothing in manual-only mode, and nothing while the
// status is not known — the chip never blocks Today.
export function ClockChip() {
  const t = useTranslations('attendance.chip');
  const router = useGuardedRouter();
  const now = useNow();
  const messages = useClockMessages();
  const status = useAttendanceStatus().data;
  useAttendanceRealtime();
  if (status === undefined || status.mode.manual_only) return null;
  const open = status.open_record;
  if (open !== null && open.business_date === todayMmt(now)) {
    return (
      <Button
        icon={<Clock />}
        fullWidth
        onClick={() => router.push('/me/clock')}
        data-testid="clock-chip"
      >
        {t('in', {
          time: messages.time(open.clock_in_at),
          branch: messages.branchName(open.branch_id),
        })}
      </Button>
    );
  }
  return (
    <Button
      variant="primary"
      icon={<Clock />}
      fullWidth
      onClick={() => router.push('/me/clock?start=1')}
      data-testid="clock-chip-in"
    >
      {t('clockIn')}
    </Button>
  );
}
