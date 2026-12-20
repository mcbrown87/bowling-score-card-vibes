'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { ACTIVITY_INTERVAL_MS } from '@/utils/activity';

export function AppActivityTracker() {
  const pathname = usePathname();
  const nextReportAt = useRef(0);

  useEffect(() => {
    const reportActivity = (event?: Event) => {
      if (event && !event.isTrusted) return;
      if (document.visibilityState !== 'visible' || Date.now() < nextReportAt.current) return;

      nextReportAt.current = Date.now() + ACTIVITY_INTERVAL_MS;
      void fetch('/api/activity', {
        method: 'POST',
        headers: { 'x-app-activity': '1' },
        keepalive: true
      }).then((response) => {
        if (response.status >= 500) nextReportAt.current = 0;
      }).catch(() => {
        nextReportAt.current = 0;
      });
    };

    reportActivity();
    document.addEventListener('click', reportActivity, { capture: true });
    document.addEventListener('keydown', reportActivity, { capture: true });
    return () => {
      document.removeEventListener('click', reportActivity, { capture: true });
      document.removeEventListener('keydown', reportActivity, { capture: true });
    };
  }, [pathname]);

  return null;
}
