import {
  afterNextRender,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
} from '@angular/core';

// Remembered here because a button that is disabled while its panel loads has lost focus by then.
let lastFocused: EventTarget | null = null;
document.addEventListener('focusin', (event) => (lastFocused = event.target));

/**
 * Editors and delete confirmations open away from the button that was pressed. This moves focus
 * (and the view) to them, and hands it back when they close, so keyboard and screen reader users
 * are not dropped at the top of the page.
 */
@Directive({ selector: '[appFocusPanel]' })
export class FocusPanel {
  /** Focus moves again when this changes, for example when another item is edited. */
  readonly appFocusPanel = input<unknown>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let opener: EventTarget | null = null;
    const enter = () => {
      if (!host.contains(lastFocused as Node | null)) opener = lastFocused;
      const target = host.querySelector<HTMLElement>('h2') ?? host;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    };
    let opened = false;
    afterNextRender(() => {
      opened = true;
      enter();
    });
    effect(() => {
      this.appFocusPanel();
      if (opened) enter();
    });
    inject(DestroyRef).onDestroy(() => {
      const active = document.activeElement;
      // Focus already moved on, for example to another page in the navigation.
      if (active && active !== document.body && !host.contains(active)) return;
      setTimeout(() => {
        if (document.activeElement !== document.body) return;
        if (opener instanceof HTMLElement) opener.focus();
        if (document.activeElement === document.body)
          document.getElementById('content')?.focus({ preventScroll: true });
      });
    });
  }
}
