import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { FsNode } from '@contract';
import { SidebarState } from '../../layout/sidebar-state.service';
import {
  ContextMenuComponent,
  IconComponent,
  type MenuAction,
  type MenuItem,
} from '../../shared/ui';
import { DrawingStore } from '../workspace/drawing.store';
import { EditorTabs } from '../workspace/editor-tabs.service';
import { ExplorerStore } from '../workspace/explorer.store';

const TAB_MENU: MenuItem[] = [
  { id: 'close', label: 'Close' },
  { id: 'close-others', label: 'Close Others' },
  { id: 'close-all', label: 'Close All' },
  { separator: true },
  { id: 'reveal', label: 'Reveal in Explorer' },
];

/** VS Code tab strip: click to switch, middle-click/× to close, drag to reorder. */
@Component({
  selector: 'app-editor-tabs',
  imports: [ContextMenuComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'tablist', 'aria-label': 'Open drawings' },
  styles: `
    :host {
      display: flex;
      height: var(--tabs-height);
      flex-shrink: 0;
      overflow-x: auto;
      overflow-y: hidden;
      background: var(--color-bg-sidebar);
      box-shadow: inset 0 -1px 0 var(--color-divider);
      scrollbar-width: none;
    }
    .tab {
      position: relative;
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      max-width: 220px;
      padding: 0 var(--space-1) 0 var(--space-3);
      flex-shrink: 0;
      box-shadow: inset -1px -1px 0 var(--color-divider);
      color: var(--color-text-secondary);
      font-size: 13px;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      &:hover {
        color: var(--color-text);
      }
      &.active {
        background: var(--color-bg);
        box-shadow: inset -1px 0 0 var(--color-divider), inset 0 1px 0 var(--color-accent);
        color: var(--color-text);
      }
      &.drop-before {
        box-shadow: inset 2px 0 0 var(--color-accent);
      }
    }
    .kind {
      color: var(--color-purple);
    }
    .label {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hint {
      color: var(--color-text-tertiary);
      font-size: var(--text-xs);
    }
    .close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border: none;
      border-radius: var(--radius-sm);
      background: none;
      color: inherit;
      ui-icon {
        visibility: hidden;
      }
      &:hover {
        background: var(--color-bg-hover);
      }
    }
    .tab:hover .close ui-icon,
    .tab.active .close ui-icon,
    .close:focus-visible ui-icon {
      visibility: visible;
    }
    // Unsaved: a dot in place of the ×, until hovered.
    .dot {
      position: absolute;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
    }
    .tab:hover .dot,
    .close:focus-visible .dot {
      display: none;
    }
    .tab.dirty:not(:hover) .close ui-icon {
      visibility: hidden;
    }
  `,
  template: `
    @for (tab of tabs.tabs(); track tab.id; let i = $index) {
      @let active = tab.id === tabs.activeId();
      @let dirty = drawings.statusOf(tab.id) !== 'saved';
      <div
        class="tab"
        role="tab"
        draggable="true"
        [tabindex]="active ? 0 : -1"
        [title]="pathOf(tab)"
        [attr.aria-selected]="active"
        [class.active]="active"
        [class.dirty]="dirty"
        [class.drop-before]="dropIndex() === i"
        (click)="tabs.open(tab.id)"
        (keydown.enter)="tabs.open(tab.id)"
        (auxclick)="onAuxClick($event, tab.id)"
        (contextmenu)="openMenu($event, tab)"
        (dragstart)="dragId.set(tab.id)"
        (dragover)="onDragOver($event, i)"
        (drop)="onDrop($event, i)"
        (dragend)="dragId.set(null); dropIndex.set(null)"
      >
        <ui-icon class="kind" name="shapes" [strokeWidth]="1.5" />
        <span class="label">{{ tab.name }}</span>
        @if (hints().get(tab.id); as hint) {
          <span class="hint">{{ hint }}</span>
        }
        <button
          type="button"
          class="close"
          [attr.aria-label]="'Close ' + tab.name"
          [title]="dirty ? 'Saving…' : 'Close'"
          (click)="$event.stopPropagation(); tabs.close(tab.id)"
        >
          @if (dirty) {
            <span class="dot"></span>
          }
          <ui-icon name="x" [size]="14" />
        </button>
      </div>
    }

    @if (menu(); as m) {
      <ui-context-menu
        [items]="menuItems"
        [x]="m.x"
        [y]="m.y"
        (action)="runMenuAction($event, m.tab)"
        (closed)="menu.set(null)"
      />
    }
  `,
})
export class EditorTabsComponent {
  protected readonly tabs = inject(EditorTabs);
  protected readonly drawings = inject(DrawingStore);
  private readonly explorer = inject(ExplorerStore);
  private readonly sidebar = inject(SidebarState);

  protected readonly menuItems = TAB_MENU;
  protected readonly menu = signal<{ x: number; y: number; tab: FsNode } | null>(null);
  protected readonly dragId = signal<string | null>(null);
  protected readonly dropIndex = signal<number | null>(null);

  /** Like VS Code: when two open tabs share a name, show their folder. */
  protected readonly hints = computed(() => {
    const tabs = this.tabs.tabs();
    const counts = new Map<string, number>();
    for (const t of tabs) counts.set(t.name.toLowerCase(), (counts.get(t.name.toLowerCase()) ?? 0) + 1);
    const byId = this.explorer.byId();
    const hints = new Map<string, string>();
    for (const t of tabs) {
      if ((counts.get(t.name.toLowerCase()) ?? 0) > 1) {
        hints.set(t.id, t.parentId ? (byId.get(t.parentId)?.name ?? '') : 'root');
      }
    }
    return hints;
  });

  protected pathOf(node: FsNode): string {
    return [...this.explorer.ancestors(node.id).map((a) => a.name), node.name].join(' / ');
  }

  protected onAuxClick(event: MouseEvent, id: string): void {
    if (event.button !== 1) return;
    event.preventDefault();
    this.tabs.close(id);
  }

  protected openMenu(event: MouseEvent, tab: FsNode): void {
    event.preventDefault();
    this.menu.set({ x: event.clientX, y: event.clientY, tab });
  }

  protected runMenuAction(action: MenuAction, tab: FsNode): void {
    switch (action.id) {
      case 'close':
        return this.tabs.close(tab.id);
      case 'close-others':
        return this.tabs.closeOthers(tab.id);
      case 'close-all':
        return this.tabs.closeAll();
      case 'reveal':
        this.sidebar.show();
        this.explorer.reveal(tab.id);
        return;
    }
  }

  protected onDragOver(event: DragEvent, index: number): void {
    if (!this.dragId()) return;
    event.preventDefault();
    this.dropIndex.set(index);
  }

  protected onDrop(event: DragEvent, index: number): void {
    event.preventDefault();
    const id = this.dragId();
    if (id) this.tabs.reorder(id, index);
    this.dragId.set(null);
    this.dropIndex.set(null);
  }
}
