import { Directive, signal } from '@angular/core';
import { tuiItemsHandlersProvider } from '@taiga-ui/core';
import type { ApprovalDuration } from '../../shared/contracts';

export const APPROVAL_DURATIONS: ApprovalDuration[] = ['once', 'hour', 'day', 'until-revoked'];
const labels: Record<ApprovalDuration, string> = {
  once: 'Normal: one attempt',
  hour: '1 hour, then auto-revoke',
  day: '24 hours, then auto-revoke',
  'until-revoked': 'Full access until revoked (risky)',
};

export function durationLabel(duration: ApprovalDuration): string {
  return labels[duration];
}

// Shared by the full window and quick access (same origin) and kept across lock reloads.
const DURATION_KEY = 'agentkey.approval-duration';
const REMEMBER_KEY = 'agentkey.approval-duration.remember';

export interface ApprovalPreference {
  duration: ApprovalDuration;
  /** Off: the choice lasts until this window reloads (lock, restart), then resets to one attempt. */
  remember: boolean;
}

/** Only allowlisted values count; anything else falls back to the safest choice. */
function parseApprovalDuration(value: string | null): ApprovalDuration {
  return APPROVAL_DURATIONS.find((duration) => duration === value) ?? 'once';
}

export function storedApprovalPreference(): ApprovalPreference {
  try {
    const remember = localStorage.getItem(REMEMBER_KEY) !== 'false';
    return {
      remember,
      duration: remember ? parseApprovalDuration(localStorage.getItem(DURATION_KEY)) : 'once',
    };
  } catch {
    return { duration: 'once', remember: true };
  }
}

export function storeApprovalPreference({ duration, remember }: ApprovalPreference): void {
  try {
    localStorage.setItem(REMEMBER_KEY, String(remember));
    if (remember) localStorage.setItem(DURATION_KEY, duration);
    else localStorage.removeItem(DURATION_KEY);
  } catch {
    // Storage is a convenience; the selection still applies to this window.
  }
}

/** Keep the stored policy values unchanged while using readable labels in both review views. */
@Directive({
  selector: 'tui-textfield[appApprovalDuration]',
  providers: [
    tuiItemsHandlersProvider<ApprovalDuration>({
      stringify: signal((value: ApprovalDuration) => labels[value]),
    }),
  ],
})
export class ApprovalDurationOptions {}
