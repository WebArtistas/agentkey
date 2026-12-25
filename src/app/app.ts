import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { disabled, form, FormField, maxLength, required } from '@angular/forms/signals';
import { TuiButton, TuiCheckbox, TuiInput, TuiRoot } from '@taiga-ui/core';
import { TuiDataListWrapper, TuiSelect } from '@taiga-ui/kit';
import type {
  CommandApproval,
  DesktopApi,
  DatabaseInput,
  SQLiteSelection,
  SQLiteSetupInput,
  ItemInput,
  ItemUpdate,
  ItemSummary,
  OperationInput,
  ProposalApproval,
  Result,
  VaultSnapshot,
} from '../../shared/contracts';
import { ItemEditor } from './item-editor';
import { OperationEditor } from './operation-editor';
import { PasswordToggle } from './password-toggle';
import { FullAccessCaution } from './full-access-caution';
import { DatabaseEditor } from './database-editor';
import { SQLiteEditor } from './sqlite-editor';
import { HttpReview } from './http-review';
import { CommandReview } from './command-review';
import { ApprovalInbox } from './approval-inbox';
import {
  APPROVAL_DURATIONS,
  ApprovalDurationOptions,
  durationLabel,
  type ApprovalPreference,
  storeApprovalPreference,
  storedApprovalPreference,
} from './approval-duration';

declare global {
  interface Window {
    agentkey?: DesktopApi;
  }
}
type Reveal = { item: string; field: string } & (
  { state: 'prompt'; error?: string } | { state: 'checking' } | { state: 'visible'; value: string }
);
type Page = 'vault' | 'operations' | 'databases' | 'access' | 'activity' | 'connect';

@Component({
  selector: 'app-root',
  imports: [
    DatePipe,
    FormField,
    TuiRoot,
    TuiButton,
    TuiCheckbox,
    TuiInput,
    TuiSelect,
    TuiDataListWrapper,
    ItemEditor,
    OperationEditor,
    PasswordToggle,
    DatabaseEditor,
    SQLiteEditor,
    HttpReview,
    CommandReview,
    ApprovalInbox,
    ApprovalDurationOptions,
    FullAccessCaution,
  ],
  templateUrl: './app.html',
  host: {
    '(window:blur)': 'reveal.set(null)',
    '(window:agentkey-conceal)': 'reveal.set(null)',
    '(document:visibilitychange)': 'reveal.set(null)',
    '(window:focus)': 'focused()',
    '(window:keydown.escape)': 'dismiss($event)',
    '(window:agentkey-approvals)': 'openApprovals()',
    '(window:storage)': 'syncDuration()',
  },
})
export class App {
  private readonly api = window.agentkey;
  private readonly injector = inject(Injector);
  protected readonly compact =
    new URLSearchParams(window.location.search).get('view') === 'compact';
  protected readonly snapshot = signal<VaultSnapshot | null>(null);
  protected readonly page = signal<Page>(this.compact ? 'access' : 'vault');
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly failure = signal('');
  protected readonly reveal = signal<Reveal | null>(null);
  protected readonly editingItem = signal(false);
  protected readonly initialItem = signal<ItemSummary | null>(null);
  protected readonly editingOperation = signal(false);
  protected readonly operationDetail = signal<{ revision: string; body: string } | null>(null);
  protected readonly editingDatabase = signal(false);
  protected readonly initialDatabase = signal<DatabaseInput | null>(null);
  protected readonly sqliteSelection = signal<SQLiteSelection | null>(null);
  protected readonly deleting = signal('');
  protected readonly connection = signal('');
  protected readonly authModel = signal({ password: '', confirmation: '' });
  protected readonly authForm = form(this.authModel, (path) => {
    required(path.password);
    maxLength(path.password, 1024);
    maxLength(path.confirmation, 1024);
  });
  protected readonly approvalModel = signal<ApprovalPreference>(storedApprovalPreference());
  // Locked while an update runs, so a quick second edit cannot be dropped by a busy act().
  protected readonly approvalForm = form(this.approvalModel, (path) => {
    disabled(path, () => this.busy());
  });
  protected readonly approvalDuration = computed(() => this.approvalModel().duration);
  /** Full access pre-ticks saved-permission consent; a caution is shown beside each box. */
  protected readonly fullAccess = computed(() => this.approvalDuration() === 'until-revoked');
  protected readonly autoApprove = computed(() => this.snapshot()?.autoApprove ?? null);
  /** Mirrors the vault; Taiga checkboxes need a form control to be interactive. */
  protected readonly autoApproveModel = linkedSignal(() => ({ enabled: !!this.autoApprove() }));
  protected readonly autoApproveForm = form(this.autoApproveModel, (path) => {
    disabled(path, () => this.busy());
  });
  protected readonly autoApproveLabel = computed(() => {
    const setting = this.autoApprove();
    return setting
      ? `${durationLabel(setting.duration)}, ${setting.remember ? 'kept after lock and restart' : 'off after lock'}`
      : '';
  });
  private readonly databaseReviews = computed(
    () =>
      [...(this.snapshot()?.databases ?? []), ...(this.snapshot()?.operations ?? [])].map(
        (policy) => policy.revision,
      ),
    { equal: (a, b) => a.length === b.length && a.every((revision, i) => revision === b[i]) },
  );
  protected readonly sharingModel = linkedSignal(() => {
    this.approvalDuration(); // Changing duration or policy requires a new acknowledgement.
    const accepted = this.fullAccess();
    return { reviews: this.databaseReviews().map((revision) => ({ revision, accepted })) };
  });
  protected readonly sharingForm = form(this.sharingModel, (path) => {
    disabled(path, () => this.busy());
  });
  protected readonly durations = APPROVAL_DURATIONS;
  protected readonly pendingCount = computed(
    () =>
      (this.snapshot()?.pending.length ?? 0) +
      (this.snapshot()?.proposals.length ?? 0) +
      (this.snapshot()?.commands.filter((request) => request.state === 'pending').length ?? 0),
  );
  protected readonly pages: { id: Page; label: string; number: string }[] = [
    { id: 'vault', label: 'Vault', number: '01' },
    { id: 'operations', label: 'API operations', number: '02' },
    { id: 'databases', label: 'Databases', number: '03' },
    { id: 'access', label: 'Approvals', number: '04' },
    { id: 'activity', label: 'Activity', number: '05' },
    { id: 'connect', label: 'Connect an agent', number: '06' },
  ];
  private refreshId = 0;
  /** Last model value that did not come from an edit in this window. */
  private notEdited = this.approvalModel();
  private displayedAutoApprove: VaultSnapshot['autoApprove'] = null;
  private readonly feedback = viewChild<ElementRef<HTMLElement>>('feedback');
  private readonly approvalInbox = viewChild(ApprovalInbox);

  constructor() {
    if (!this.api) {
      this.failure.set(
        'Open AgentKey as a desktop app. The vault is intentionally unavailable in a normal browser.',
      );
      return;
    }
    void this.refresh();
    void this.api
      .connection()
      .then((result) => {
        if (result.ok) {
          this.connection.set(
            JSON.stringify(
              {
                mcpServers: {
                  agentkey: {
                    command: result.value.command,
                    args: result.value.args,
                    ...(result.value.env ? { env: result.value.env } : {}),
                  },
                },
              },
              null,
              2,
            ),
          );
        }
      })
      .catch(() => this.failure.set('Agent connection details are unavailable.'));
    const timer = setInterval(() => {
      if (!this.busy()) void this.refresh();
    }, 2000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => storeApprovalPreference(this.approvalModel()));
    // The vault's active setting wins over a stale local choice (other window, unlock), so a
    // later edit here starts from what is really in force.
    effect(() => {
      const current = this.autoApprove();
      const model = untracked(this.approvalModel);
      // A pending local edit belongs to the revision we displayed, not a newer snapshot.
      if (model !== this.notEdited) return;
      this.displayedAutoApprove = current;
      if (!current) return;
      if (current.duration !== model.duration || current.remember !== model.remember) {
        this.notEdited = { duration: current.duration, remember: current.remember };
        this.approvalModel.set(this.notEdited);
      }
    });
    // While auto-approve is on, this window's duration and Remember edits apply to it too.
    effect(() => {
      const model = this.approvalModel();
      if (model === this.notEdited) return;
      this.notEdited = model;
      const current = this.displayedAutoApprove;
      if (current && (current.duration !== model.duration || current.remember !== model.remember))
        untracked(
          () =>
            void this.act(
              () =>
                this.api!.setAutoApprove({
                  action: 'update',
                  revision: current.revision,
                  setting: model,
                }),
              'Auto-approve updated.',
            ),
        );
    });
  }
  /** The other window changed the shared preference; follow it here too. */
  protected syncDuration(): void {
    const stored = storedApprovalPreference();
    const current = this.approvalModel();
    // Turning remembering off elsewhere does not reset this window's current choice.
    const next = stored.remember ? stored : { ...current, remember: false };
    if (next.duration !== current.duration || next.remember !== current.remember) {
      this.notEdited = next; // The editing window already applied it to auto-approve.
      this.approvalModel.set(next);
    }
  }
  protected async setAutoApprove(enabled: boolean): Promise<void> {
    await this.act(
      () =>
        this.api!.setAutoApprove(
          enabled ? { action: 'enable', setting: this.approvalModel() } : null,
        ),
      enabled ? 'Auto-approve is on.' : 'Auto-approve is off.',
    );
    // A refused change must not leave the box showing a state the vault does not have.
    this.autoApproveModel.set({ enabled: !!this.autoApprove() });
  }
  protected skipToContent(event: Event): void {
    // A hash link would navigate away from the custom-protocol document.
    event.preventDefault();
    document.getElementById('content')?.focus();
  }
  protected openApprovals(): void {
    this.navigate('access');
    this.approvalInbox()?.showPending();
    this.focused();
  }
  protected focused(): void {
    if (this.api && !this.busy()) void this.refresh();
  }
  protected dismiss(event?: Event): void {
    // Escape first belongs to an open choice list, not its surrounding tray panel.
    if (event && document.querySelector('[role="listbox"]')) return;
    if (this.reveal()) {
      this.reveal.set(null);
      if (event) {
        event.preventDefault();
        return;
      }
    }
    if (this.compact && !event?.defaultPrevented) {
      event?.preventDefault();
      void this.api?.hidePanel().catch(() => this.failure.set('Unable to hide quick access.'));
    }
  }
  protected async showWindow(view: 'full' | 'compact'): Promise<void> {
    await this.act(() => this.api!.showWindow(view), '');
  }
  protected navigate(page: Page): void {
    this.reveal.set(null);
    this.clearSharingConsent();
    void this.cancelSQLite();
    this.page.set(page);
    this.editingItem.set(false);
    this.editingOperation.set(false);
    this.operationDetail.set(null);
    this.editingDatabase.set(false);
    this.sqliteSelection.set(null);
    this.deleting.set('');
    this.failure.set('');
    this.message.set('');
  }
  protected async authenticate(): Promise<void> {
    const { password, confirmation } = this.authModel();
    if (!this.snapshot()?.initialized && password !== confirmation) {
      this.failure.set('The passphrases do not match.');
      return;
    }
    await this.act(
      () =>
        this.snapshot()?.initialized ? this.api!.unlock(password) : this.api!.initialize(password),
      'Vault unlocked.',
    );
    this.authModel.set({ password: '', confirmation: '' });
  }
  protected async lock(): Promise<void> {
    this.reveal.set(null);
    this.operationDetail.set(null);
    this.clearSharingConsent();
    await this.act(() => this.api!.lock(), 'Vault locked.');
  }
  protected async showSavedField(
    target: Reveal,
    input: HTMLInputElement,
    toggle: HTMLButtonElement,
  ): Promise<void> {
    if (target !== this.reveal() || target.state !== 'prompt' || !input.value) return;
    const { item, field } = target;
    const checking = { item, field, state: 'checking' } as const;
    this.reveal.set(checking);
    let next: Reveal;
    try {
      const request = this.api!.revealField(item, field, input.value);
      input.value = '';
      const result = await request;
      next = result.ok
        ? { item, field, state: 'visible', value: result.value }
        : { item, field, state: 'prompt', error: result.error };
    } catch {
      next = { item, field, state: 'prompt', error: 'Unable to show this value.' };
    } finally {
      input.value = '';
    }
    // Concealment or switching fields invalidates pending results and focus moves.
    if (this.reveal() !== checking) return;
    this.reveal.set(next);
    afterNextRender(
      () => {
        if (this.reveal() === next && document.activeElement === document.body)
          (next.state === 'visible' ? toggle : input).focus();
      },
      { injector: this.injector },
    );
  }
  protected newItem(item: ItemSummary | null = null): void {
    this.reveal.set(null);
    this.failure.set('');
    this.initialItem.set(item);
    this.editingItem.set(true);
  }
  protected async saveItem(item: ItemInput): Promise<void> {
    this.reveal.set(null);
    if (
      await this.act(
        () => this.api!.saveItem(item),
        'Item encrypted and saved. Related approvals were revoked.',
      )
    )
      this.editingItem.set(false);
  }
  protected async updateItem(update: ItemUpdate): Promise<void> {
    this.reveal.set(null);
    if (
      await this.act(
        () => this.api!.updateItem(update),
        'Item updated. Related approvals were revoked.',
      )
    )
      this.editingItem.set(false);
    else if (this.failure())
      afterNextRender(() => this.feedback()?.nativeElement.focus(), { injector: this.injector });
  }
  protected async saveOperation(operation: OperationInput): Promise<void> {
    if (
      await this.act(
        () => this.api!.saveOperation(operation),
        'Operation saved. Approval is required before an agent can run it.',
      )
    )
      this.editingOperation.set(false);
  }
  protected async approveCommand(input: CommandApproval): Promise<void> {
    if (await this.act(() => this.api!.approveCommand(input), 'Command approved for one attempt.'))
      this.approvalInbox()?.focusAfterDecision();
  }
  protected async dismissCommand(revision: string): Promise<void> {
    if (
      await this.act(
        () => this.api!.dismissCommand(revision),
        'Command access ended. Cancellation cannot undo effects.',
      )
    )
      this.approvalInbox()?.focusAfterDecision();
  }
  protected async approveProposal(input: ProposalApproval): Promise<void> {
    if (
      await this.act(
        () => this.api!.approveProposal(input),
        'Request saved and approved. The agent can now run it.',
      )
    )
      this.approvalInbox()?.focusAfterDecision();
  }
  protected async dismissProposal(revision: string): Promise<void> {
    if (
      await this.act(
        () => this.api!.dismissProposal(revision),
        'Request dismissed. No access was granted.',
      )
    )
      this.approvalInbox()?.focusAfterDecision();
  }
  protected async reviewOperation(name: string, revision: string): Promise<void> {
    await this.act(async () => {
      const result = await this.api!.reviewOperation(name);
      if (!result.ok) return result;
      this.operationDetail.set({ revision, body: result.value.body });
      return { ok: true, value: undefined };
    }, '');
  }
  protected async prepareSQLite(source: 'demo' | 'file'): Promise<void> {
    this.sqliteSelection.set(null);
    this.editingDatabase.set(false);
    await this.act(async () => {
      const result = await this.api!.prepareSQLite(source);
      if (!result.ok) return result;
      this.sqliteSelection.set(result.value);
      return { ok: true, value: undefined };
    }, '');
  }
  protected async cancelSQLite(): Promise<void> {
    const selection = this.sqliteSelection();
    if (!selection) return;
    this.sqliteSelection.set(null);
    try {
      const result = await this.api?.cancelSQLite(selection.token);
      if (result && !result.ok) this.failure.set(result.error);
    } catch {
      this.failure.set('Unable to clear the SQLite selection. Lock the vault to discard it.');
    }
  }
  protected async saveSQLite(input: SQLiteSetupInput): Promise<void> {
    if (
      await this.act(
        () => this.api!.saveSQLite(input),
        'Encrypted SQLite snapshot saved. Consent and approval are required before an agent reads rows.',
      )
    )
      this.sqliteSelection.set(null);
  }
  protected newDatabase(database: DatabaseInput | null = null): void {
    this.sqliteSelection.set(null);
    this.initialDatabase.set(database);
    this.editingDatabase.set(true);
  }
  protected async saveDatabase(database: DatabaseInput): Promise<void> {
    if (
      await this.act(
        () => this.api!.saveDatabase(database),
        'Database policy saved. Related approvals were revoked.',
      )
    )
      this.editingDatabase.set(false);
  }
  protected async removeItem(name: string): Promise<void> {
    await this.act(() => this.api!.deleteItem(name), 'Item and its operations deleted.');
    this.deleting.set('');
  }
  protected async removeOperation(name: string): Promise<void> {
    await this.act(() => this.api!.deleteOperation(name), 'Operation deleted.');
    this.deleting.set('');
  }
  protected sharingAccepted(revision: string): boolean {
    return this.sharingModel().reviews.some(
      (review) => review.revision === revision && review.accepted,
    );
  }
  private clearSharingConsent(): void {
    const accepted = this.fullAccess();
    this.sharingModel.update((model) => ({
      reviews: model.reviews.map((review) => ({ ...review, accepted })),
    }));
  }
  protected acceptDataSharing(revision: string, event: Event): void {
    const checked = event.target instanceof HTMLInputElement && event.target.checked;
    this.sharingModel.update((model) => ({
      reviews: model.reviews.map((review) => ({
        ...review,
        // Normally one consent at a time; full access keeps the other pre-ticked boxes.
        accepted: review.revision === revision ? checked : this.fullAccess() && review.accepted,
      })),
    }));
  }
  protected async approve(name: string, revision: string): Promise<void> {
    const accepted = this.sharingAccepted(revision);
    this.clearSharingConsent();
    if (
      await this.act(
        () => this.api!.approve(name, this.approvalDuration(), revision, accepted),
        'Approval saved for local clients.',
      )
    )
      this.approvalInbox()?.focusAfterDecision();
  }
  protected async revoke(name: string): Promise<void> {
    if (
      await this.act(
        () => this.api!.revoke(name),
        'Access revoked. In-flight requests were cancelled where possible.',
      )
    )
      this.approvalInbox()?.focusAfterDecision();
  }
  protected grant(name: string) {
    return this.snapshot()?.grants.find((grant) => grant.operation === name);
  }
  private async refresh(): Promise<void> {
    const id = ++this.refreshId;
    try {
      const result = await this.api!.snapshot();
      if (id !== this.refreshId) return;
      if (result.ok) {
        if (!result.value.unlocked) this.operationDetail.set(null);
        const target = this.reveal();
        if (
          target &&
          !result.value.items.some(
            (item) => item.name === target.item && item.fields.includes(target.field),
          )
        )
          this.reveal.set(null);
        this.snapshot.set(result.value);
      } else this.failure.set(result.error);
    } catch {
      this.failure.set('The desktop connection is unavailable.');
    }
  }
  private async act(action: () => Promise<Result<void>>, success: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.failure.set('');
    this.message.set('');
    ++this.refreshId;
    try {
      const result = await action();
      if (!result.ok) {
        this.failure.set(result.error);
        return false;
      }
      await this.refresh();
      this.message.set(success);
      return true;
    } catch {
      this.failure.set('The operation could not be completed.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
