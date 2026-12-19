import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { applyEach, form, FormField, maxLength, pattern, required } from '@angular/forms/signals';
import { TuiButton, TuiInput } from '@taiga-ui/core';
import type { ItemInput, ItemKind, ItemSummary, ItemUpdate } from '../../shared/contracts';
import { PasswordToggle } from './password-toggle';
import { generatePassword } from './password-generator';

interface EditorDraft {
  name: string;
  kind: ItemKind;
  fields: { name: string; value: string; source: string | null }[];
}

@Component({
  selector: 'app-item-editor',
  imports: [FormField, TuiButton, TuiInput, PasswordToggle],
  template: `
    <form class="editor" (submit)="$event.preventDefault(); submit()" autocomplete="off">
      <div class="section-heading">
        <h2>{{ initial() ? 'Edit ' + initial()!.name : 'New vault item' }}</h2>
        <button tuiButton appearance="flat" size="s" type="button" (click)="cancel.emit()">
          Cancel
        </button>
      </div>
      @if (!initial()) {
        <div class="choices" aria-label="Item type">
          @for (kind of kinds; track kind.value) {
            <button
              tuiButton
              type="button"
              [appearance]="draft().kind === kind.value ? 'primary' : 'secondary'"
              [attr.aria-pressed]="draft().kind === kind.value"
              (click)="changeKind(kind.value)"
            >
              {{ kind.label }}
            </button>
          }
        </div>
      }
      <tui-textfield [tuiTextfieldCleaner]="false"
        ><label tuiLabel>Item name</label
        ><input tuiInput [formField]="fields.name" placeholder="work-api"
      /></tui-textfield>
      @for (field of fields.fields; track $index; let index = $index) {
        <div class="field-row">
          @if (draft().kind === 'group') {
            <tui-textfield [tuiTextfieldCleaner]="false"
              ><label tuiLabel>Variable name {{ index + 1 }}</label
              ><input tuiInput [formField]="field.name"
            /></tui-textfield>
          }
          <tui-textfield [tuiTextfieldCleaner]="false">
            <label tuiLabel>{{
              draft().kind === 'group'
                ? 'Secret value ' + (index + 1)
                : draft().kind === 'secret'
                  ? 'Secret value'
                  : index === 0
                    ? 'Username'
                    : 'Password'
            }}</label>
            <input
              tuiInput
              [formField]="field.value"
              [placeholder]="field.source().value() ? 'Leave blank to keep current' : ''"
              [type]="
                (draft().kind === 'login' && index === 0) || visibility.visible()
                  ? 'text'
                  : 'password'
              "
              autocomplete="off"
              spellcheck="false"
            />
            @if (draft().kind !== 'login' || index !== 0) {
              <button
                tuiButton
                appearance="flat"
                size="s"
                type="button"
                [attr.aria-label]="
                  'Generate ' +
                  (draft().kind === 'group'
                    ? 'secret value ' + (index + 1)
                    : draft().kind === 'login'
                      ? 'password'
                      : 'secret value')
                "
                (click)="generate(index)"
              >
                Generate
              </button>
            }
            <button
              tuiButton
              appPasswordToggle
              #visibility
              appearance="flat"
              size="s"
              [style.display]="draft().kind === 'login' && index === 0 ? 'none' : null"
              [fieldName]="
                draft().kind === 'group'
                  ? 'secret value ' + field.name().value()
                  : draft().kind === 'login'
                    ? 'password'
                    : 'secret value'
              "
            ></button>
          </tui-textfield>
          @if (draft().kind === 'group' && draft().fields.length > 1) {
            <button
              tuiButton
              appearance="flat"
              size="s"
              type="button"
              [attr.aria-label]="'Remove variable ' + (index + 1)"
              (click)="remove(index)"
            >
              Remove
            </button>
          }
        </div>
      }
      @if (draft().kind === 'group') {
        <button
          tuiButton
          appearance="secondary"
          type="button"
          [disabled]="draft().fields.length >= 32"
          (click)="add()"
        >
          Add variable
        </button>
      }
      <p class="hint">
        Agents see names, never these values. Generate fills a random 24-character value. To view a
        saved field, choose Show in the vault and enter your vault passphrase.
        @if (initial()) {
          Blank fields keep their saved values. Saving renames linked operations and databases and
          revokes their approvals.
        } @else {
          Saving an existing name replaces its fields and revokes related approvals.
        }
        Keep names non-sensitive.
      </p>
      <button tuiButton type="submit" [disabled]="busy() || (!!initial() && !changed())">
        {{ busy() ? 'Saving…' : 'Save encrypted item' }}
      </button>
    </form>
  `,
})
export class ItemEditor {
  readonly initial = input<ItemSummary | null>(null);
  readonly busy = input(false);
  readonly save = output<ItemInput>();
  readonly update = output<ItemUpdate>();
  readonly cancel = output<void>();
  protected readonly kinds: { value: ItemKind; label: string }[] = [
    { value: 'secret', label: 'Single secret' },
    { value: 'login', label: 'Login' },
    { value: 'group', label: 'Variable group' },
  ];
  /** `source` names the saved field whose value a blank edit keeps; null for new fields. */
  protected readonly draft = linkedSignal<EditorDraft>(() => {
    const item = this.initial();
    return item
      ? {
          name: item.name,
          kind: item.kind,
          fields: item.fields.map((name) => ({ name, value: '', source: name })),
        }
      : { name: '', kind: 'secret', fields: [{ name: 'value', value: '', source: null }] };
  });
  protected readonly fields = form(this.draft, (path) => {
    required(path.name);
    pattern(path.name, /^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/);
    maxLength(path.name, 64);
    applyEach(path.fields, (field) => {
      required(field.name);
      maxLength(field.name, 64);
      required(field.value, { when: ({ valueOf }) => valueOf(field.source) === null });
      maxLength(field.value, 8192);
    });
  });
  protected readonly changed = computed(() => {
    const item = this.initial();
    const draft = this.draft();
    return (
      !item ||
      draft.name !== item.name ||
      draft.fields.length !== item.fields.length ||
      draft.fields.some((field, i) => field.value !== '' || field.name !== item.fields[i])
    );
  });
  protected submit(): void {
    const item = this.initial();
    const draft = this.draft();
    if (item)
      this.update.emit({
        name: item.name,
        revision: item.revision,
        newName: draft.name,
        fields: draft.fields,
      });
    else
      this.save.emit({
        name: draft.name,
        kind: draft.kind,
        fields: draft.fields.map(({ name, value }) => ({ name, value })),
      });
  }
  protected changeKind(kind: ItemKind): void {
    this.draft.update((item) => ({
      ...item,
      kind,
      fields: (kind === 'login'
        ? ['username', 'password']
        : kind === 'secret'
          ? ['value']
          : ['API_KEY']
      ).map((name) => ({ name, value: '', source: null })),
    }));
  }
  protected generate(index: number): void {
    const value = generatePassword();
    this.draft.update((item) => ({
      ...item,
      fields: item.fields.map((field, i) => (i === index ? { ...field, value } : field)),
    }));
  }
  protected add(): void {
    this.draft.update((item) => ({
      ...item,
      fields: [...item.fields, { name: '', value: '', source: null }],
    }));
  }
  protected remove(index: number): void {
    this.draft.update((item) => ({
      ...item,
      fields: item.fields.filter((_field, i) => i !== index),
    }));
  }
}
