import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { BreadcrumbsComponent } from '../../features/editor/breadcrumbs.component';
import { EditorTabsComponent } from '../../features/editor/editor-tabs.component';
import { ExplorerComponent } from '../../features/explorer/explorer.component';
import { EditorTabs } from '../../features/workspace/editor-tabs.service';
import { ActivityBarComponent } from '../activity-bar.component';
import { SidebarState } from '../sidebar-state.service';
import { StatusBarComponent } from '../status-bar.component';

/**
 * VS Code-like frame:
 *   activity bar | explorer (resizable) | tabs + breadcrumbs + editor (projected)
 *   status bar
 */
@Component({
  selector: 'app-workbench',
  imports: [
    ActivityBarComponent,
    BreadcrumbsComponent,
    EditorTabsComponent,
    ExplorerComponent,
    StatusBarComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.--sidebar-width.px]': 'sidebar.width()',
    '[class.resizing]': 'resizing()',
    '(document:keydown)': 'onKeydown($event)',
  },
  styleUrl: './workbench.component.scss',
  template: `
    <div class="body">
      <app-activity-bar />
      <aside
        class="sidebar"
        aria-label="Explorer"
        [class.hidden]="!sidebar.visible()"
        [class.mobile]="sidebar.isMobile()"
      >
        <app-explorer />
      </aside>
      @if (sidebar.visible() && !sidebar.isMobile()) {
        <div
          class="sash"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize explorer"
          title="Drag to resize · double-click to reset"
          (pointerdown)="startResize($event)"
          (dblclick)="sidebar.resetWidth()"
        ></div>
      }
      @if (sidebar.mobileOpen()) {
        <div class="scrim" (click)="sidebar.closeMobile()"></div>
      }
      <div class="editor-group">
        @if (tabs.tabs().length) {
          <app-editor-tabs />
        }
        @if (tabs.activeNode()) {
          <app-breadcrumbs />
        }
        <main class="editor">
          <ng-content />
        </main>
      </div>
    </div>
    <app-status-bar />
  `,
})
export class WorkbenchComponent {
  protected readonly sidebar = inject(SidebarState);
  protected readonly tabs = inject(EditorTabs);
  protected readonly resizing = signal(false);

  protected onKeydown(event: KeyboardEvent): void {
    // Cmd/Ctrl+B toggles the sidebar, as in VS Code.
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'b') {
      event.preventDefault();
      this.sidebar.toggle();
    }
  }

  protected startResize(event: PointerEvent): void {
    event.preventDefault();
    const sash = event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const startWidth = this.sidebar.width();
    sash.setPointerCapture(event.pointerId);
    this.resizing.set(true);

    const onMove = (e: PointerEvent) => this.sidebar.setWidth(startWidth + e.clientX - startX);
    const onUp = (e: PointerEvent) => {
      this.sidebar.setWidth(startWidth + e.clientX - startX, true);
      this.resizing.set(false);
      sash.removeEventListener('pointermove', onMove);
      sash.removeEventListener('pointerup', onUp);
      sash.removeEventListener('pointercancel', onUp);
    };
    sash.addEventListener('pointermove', onMove);
    sash.addEventListener('pointerup', onUp);
    sash.addEventListener('pointercancel', onUp);
  }
}
