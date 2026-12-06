import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { FsNode, NodeType } from '@contract';
import { SidebarState } from '../../layout/sidebar-state.service';
import { IconComponent } from '../../shared/ui';
import { EditorTabs } from '../workspace/editor-tabs.service';
import { ExplorerStore } from '../workspace/explorer.store';

const RECENT_LIMIT = 8;
const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

function ago(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

/** Empty editor area (no drawing open), modelled on VS Code's Welcome page. */
@Component({
  selector: 'app-welcome',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      height: 100%;
      overflow-y: auto;
    }
    .welcome {
      max-width: 760px;
      margin: 0 auto;
      padding: var(--space-16) var(--space-8);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      margin-bottom: var(--space-12);
    }
    .logo {
      color: var(--color-purple);
    }
    h1 {
      font-size: var(--text-2xl);
      font-weight: var(--weight-regular);
    }
    .tagline {
      margin-top: var(--space-1);
      color: var(--color-text-secondary);
      font-size: var(--text-md);
    }
    .columns {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: var(--space-10);
    }
    h2 {
      margin-bottom: var(--space-3);
      font-size: var(--text-md);
      font-weight: var(--weight-regular);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li + li {
      margin-top: 2px;
    }
    .link {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      width: 100%;
      min-width: 0;
      padding: 3px 0;
      border: none;
      background: none;
      color: var(--color-accent);
      font-size: 13px;
      text-align: left;
      &:hover .name {
        text-decoration: underline;
      }
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta {
      flex-shrink: 0;
      margin-left: auto;
      color: var(--color-text-tertiary);
    }
    .muted {
      color: var(--color-text-secondary);
      font-size: 13px;
    }
  `,
  template: `
    <div class="welcome">
      <div class="brand">
        <ui-icon class="logo" name="shapes" [size]="56" [strokeWidth]="1.25" />
        <div>
          <h1>Sketch</h1>
          <p class="tagline">Excalidraw whiteboards, organized in folders.</p>
        </div>
      </div>

      <div class="columns">
        <section>
          <h2>Start</h2>
          <ul>
            <li>
              <button type="button" class="link" (click)="create('drawing')">
                <ui-icon name="file-plus" [strokeWidth]="1.5" />
                <span class="name">New Drawing…</span>
              </button>
            </li>
            <li>
              <button type="button" class="link" (click)="create('folder')">
                <ui-icon name="folder-plus" [strokeWidth]="1.5" />
                <span class="name">New Folder…</span>
              </button>
            </li>
          </ul>
        </section>

        <section>
          <h2>Recent</h2>
          @if (recent().length) {
            <ul>
              @for (item of recent(); track item.node.id) {
                <li>
                  <button type="button" class="link" [title]="item.path" (click)="tabs.open(item.node.id)">
                    <ui-icon name="shapes" [strokeWidth]="1.5" />
                    <span class="name">{{ item.node.name }}</span>
                    <span class="meta">{{ item.when }}</span>
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p class="muted">Drawings you edit will show up here.</p>
          }
        </section>
      </div>
    </div>
  `,
})
export class WelcomeComponent {
  protected readonly tabs = inject(EditorTabs);
  private readonly explorer = inject(ExplorerStore);
  private readonly sidebar = inject(SidebarState);

  protected readonly recent = computed(() =>
    (this.explorer.nodes() ?? [])
      .filter((n): n is FsNode => n.type === 'drawing')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, RECENT_LIMIT)
      .map((node) => ({
        node,
        when: ago(node.updatedAt),
        path: [...this.explorer.ancestors(node.id).map((a) => a.name), node.name].join(' / '),
      })),
  );

  /** New items go in the explorer, where they're named inline (like VS Code). */
  protected create(type: NodeType): void {
    this.sidebar.show();
    this.explorer.startCreate(type, null);
  }
}
