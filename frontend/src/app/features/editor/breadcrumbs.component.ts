import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { FsNode } from '@contract';
import { SidebarState } from '../../layout/sidebar-state.service';
import { IconComponent } from '../../shared/ui';
import { EditorTabs } from '../workspace/editor-tabs.service';
import { ExplorerStore } from '../workspace/explorer.store';

/** "folder › folder › drawing" under the tabs; folders reveal in the explorer. */
@Component({
  selector: 'app-breadcrumbs',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-label': 'Breadcrumbs' },
  styles: `
    :host {
      display: flex;
      align-items: center;
      height: var(--breadcrumbs-height);
      padding: 0 var(--space-3);
      flex-shrink: 0;
      overflow: hidden;
      background: var(--color-bg);
      box-shadow: inset 0 -1px 0 var(--color-divider);
      color: var(--color-text-secondary);
      font-size: 13px;
      white-space: nowrap;
    }
    .crumb {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0 2px;
      border: none;
      border-radius: var(--radius-xs);
      background: none;
      color: inherit;
      font-size: inherit;
    }
    button.crumb:hover {
      color: var(--color-text);
    }
    .current {
      color: var(--color-text);
    }
    .current ui-icon {
      color: var(--color-purple);
    }
    .sep {
      color: var(--color-text-tertiary);
    }
  `,
  template: `
    @if (tabs.activeNode(); as node) {
      @for (folder of folders(); track folder.id) {
        <button type="button" class="crumb" (click)="reveal(folder)">
          <ui-icon name="folder" [size]="14" [strokeWidth]="1.5" />
          {{ folder.name }}
        </button>
        <ui-icon class="sep" name="chevron-right" [size]="14" [strokeWidth]="1.5" />
      }
      <span class="crumb current" aria-current="page">
        <ui-icon name="shapes" [size]="14" [strokeWidth]="1.5" />
        {{ node.name }}
      </span>
    }
  `,
})
export class BreadcrumbsComponent {
  protected readonly tabs = inject(EditorTabs);
  private readonly explorer = inject(ExplorerStore);
  private readonly sidebar = inject(SidebarState);

  protected readonly folders = computed(() => {
    const node = this.tabs.activeNode();
    // Re-evaluate when the tree changes (renames, moves).
    this.explorer.byId();
    return node ? this.explorer.ancestors(node.id) : [];
  });

  protected reveal(folder: FsNode): void {
    this.sidebar.show();
    this.explorer.reveal(folder.id);
    this.explorer.setExpanded(folder.id, true);
  }
}
