import { booleanAttribute, Component, input } from '@angular/core';

/** Shown wherever "Full access until revoked" pre-ticks a consent box. */
@Component({
  selector: 'app-full-access-caution',
  template: `
    <p class="notice full-access-caution" role="note">
      @if (brief()) {
        <strong>Caution:</strong> consent is pre-ticked while full access is selected. Check each
        request before approving.
      } @else {
        <strong>Caution: full access until revoked.</strong> Consent is pre-ticked for you. Once
        approved, agents can repeat this without asking again, even after restarts, until you revoke
        it. Repeats can change, delete or share data. Untick consent if you are unsure.
      }
    </p>
  `,
})
export class FullAccessCaution {
  /** Short form for the shared duration setting, where no single request is shown. */
  readonly brief = input(false, { transform: booleanAttribute });
}
