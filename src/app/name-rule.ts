import { Component, input } from '@angular/core';
import {
  type Field,
  FormField,
  maxLength,
  pattern,
  required,
  type SchemaPath,
} from '@angular/forms/signals';
import { TuiError } from '@taiga-ui/core';

/** Mirrors `nameSchema` in core/schema.ts, which still has the final say. */
export function validName(path: SchemaPath<string>): void {
  required(path, { message: 'Enter a name.' });
  pattern(path, /^[a-zA-Z][a-zA-Z0-9_.-]*$/, {
    message: 'Start with a letter. Then use only letters, numbers, dots, dashes or underscores.',
  });
  maxLength(path, 64);
}

/** States the naming rule under a name field, and swaps it for the error in the same space. */
@Component({
  selector: 'app-name-rule',
  imports: [FormField, TuiError],
  template: `
    <p class="hint">Start with a letter. No spaces.</p>
    <tui-error [formField]="field()" />
  `,
})
export class NameRule {
  readonly field = input.required<Field<string>>();
}
