import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AuthService } from '../core/auth/auth.service';
import { DrawingStore } from '../features/workspace/drawing.store';
import { EditorTabs } from '../features/workspace/editor-tabs.service';
import { ExplorerStore } from '../features/workspace/explorer.store';
import { IconComponent, SpinnerComponent } from '../shared/ui';

/** Bottom strip: save state of the active drawing on the left, workspace info on the right. */
@Component({
  selector: 'app-status-bar',
  imports: [IconComponent, SpinnerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status' },
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      height: var(--statusbar-height);
      padding: 0 var(--space-2);
      flex-shrink: 0;
      background: var(--color-bg-sidebar);
      box-shadow: inset 0 1px 0 var(--color-divider);
      color: var(--color-text-secondary);
      font-size: var(--text-xs);
      white-space: nowrap;
    }
    .item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 100%;
      padding: 0 var(--space-2);
      border: none;
      background: none;
      color: inherit;
      font-size: inherit;
    }
    button.item:hover {
      background: var(--color-bg-hover);
      color: var(--color-text);
    }
    .error {
      color: var(--color-danger);
    }
    .spacer {
      flex: 1;
    }
  `,
  template: `
    @if (tabs.activeNode(); as node) {
      @switch (status()) {
        @case ('saved') {
          <span class="item"><ui-icon name="cloud-check" [size]="14" /> Saved</span>
        }
        @case ('error') {
          <button type="button" class="item error" title="Retry saving" (click)="drawings.retry(node.id)">
            <ui-icon name="alert-circle" [size]="14" /> Save failed — Retry
          </button>
        }
        @default {
          <span class="item"><ui-spinner [size]="11" /> Saving…</span>
        }
      }
    }
    <span class="spacer"></span>
    @if (counts(); as c) {
      <span class="item">{{ c }}</span>
    }
    @if (auth.user(); as user) {
      <span class="item"><ui-icon name="user" [size]="14" /> {{ user.username }}</span>
    }
  `,
})
export class StatusBarComponent {
  protected readonly tabs = inject(EditorTabs);
  protected readonly drawings = inject(DrawingStore);
  protected readonly auth = inject(AuthService);
  private readonly explorer = inject(ExplorerStore);

  protected readonly status = computed(() => {
    const id = this.tabs.activeId();
    return id ? this.drawings.statusOf(id) : 'saved';
  });

  protected readonly counts = computed(() => {
    const nodes = this.explorer.nodes();
    if (!nodes) return null;
    const drawings = nodes.filter((n) => n.type === 'drawing').length;
    const folders = nodes.length - drawings;
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    return `${plural(drawings, 'drawing')} · ${plural(folders, 'folder')}`;
  });
}
