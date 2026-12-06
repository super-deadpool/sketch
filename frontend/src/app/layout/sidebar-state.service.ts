import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { safeStorage } from '../core/utils/storage';

const COLLAPSED_KEY = 'sketch.sidebarCollapsed';
const WIDTH_KEY = 'sketch.sidebarWidth';
const MOBILE_QUERY = '(max-width: 768px)';

export const SIDEBAR_MIN_WIDTH = 170;
export const SIDEBAR_MAX_WIDTH = 600;
const DEFAULT_WIDTH = 260;

function clampWidth(width: number): number {
  return Math.round(Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, width)));
}

/**
 * Desktop: sidebar is docked, resizable, and can be hidden (all remembered).
 * Mobile:  sidebar is an off-canvas drawer.
 */
@Injectable({ providedIn: 'root' })
export class SidebarState {
  private readonly media = inject(DOCUMENT).defaultView?.matchMedia(MOBILE_QUERY);

  readonly isMobile = signal(this.media?.matches ?? false);
  readonly collapsed = signal(safeStorage.get(COLLAPSED_KEY) === 'true');
  readonly mobileOpen = signal(false);
  readonly width = signal(clampWidth(Number(safeStorage.get(WIDTH_KEY)) || DEFAULT_WIDTH));

  readonly visible = computed(() => (this.isMobile() ? this.mobileOpen() : !this.collapsed()));

  constructor() {
    this.media?.addEventListener('change', (e) => {
      this.isMobile.set(e.matches);
      this.mobileOpen.set(false);
    });
  }

  show(): void {
    if (this.isMobile()) this.mobileOpen.set(true);
    else this.setCollapsed(false);
  }

  hide(): void {
    if (this.isMobile()) this.mobileOpen.set(false);
    else this.setCollapsed(true);
  }

  toggle(): void {
    if (this.visible()) this.hide();
    else this.show();
  }

  closeMobile(): void {
    this.mobileOpen.set(false);
  }

  /** Live update while dragging the sash; `persist` once the drag ends. */
  setWidth(width: number, persist = false): void {
    this.width.set(clampWidth(width));
    if (persist) safeStorage.set(WIDTH_KEY, String(this.width()));
  }

  resetWidth(): void {
    this.setWidth(DEFAULT_WIDTH, true);
  }

  private setCollapsed(value: boolean): void {
    this.collapsed.set(value);
    safeStorage.set(COLLAPSED_KEY, String(value));
  }
}
