import { Location } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import type { FsNode } from '@contract';
import { AuthService } from '../../core/auth/auth.service';
import { safeStorage } from '../../core/utils/storage';
import { ExplorerStore } from './explorer.store';

const tabsKey = (userId: string) => `sketch.tabs.${userId}`;

interface SavedTabs {
  ids: string[];
  active: string | null;
}

function readSaved(userId: string): SavedTabs {
  try {
    const saved = JSON.parse(safeStorage.get(tabsKey(userId)) ?? 'null') as SavedTabs | null;
    return Array.isArray(saved?.ids) ? saved : { ids: [], active: null };
  } catch {
    return { ids: [], active: null };
  }
}

/** "/d/<id>" -> id */
function drawingIdFromUrl(router: Router, url: string): string | null {
  const segments = router.parseUrl(url).root.children['primary']?.segments ?? [];
  return segments[0]?.path === 'd' && segments[1] ? segments[1].path : null;
}

/**
 * Open editors, like VS Code's tab strip. The URL is the source of truth for
 * the active tab (/d/:id); opening a drawing adds a tab next to the active one.
 * Tabs are remembered per user across reloads.
 */
@Injectable({ providedIn: 'root' })
export class EditorTabs {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthService);
  private readonly explorer = inject(ExplorerStore);

  private readonly openIds = signal<string[]>([]);
  readonly activeId = signal<string | null>(null);

  /** Open drawings, in tab order (unknown ids are skipped). */
  readonly tabs = computed<FsNode[]>(() => {
    const byId = this.explorer.byId();
    return this.openIds().flatMap((id) => byId.get(id) ?? []);
  });

  readonly activeNode = computed(() => this.explorer.byId().get(this.activeId() ?? '') ?? null);

  constructor() {
    const sub = this.router.events.subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      const id = drawingIdFromUrl(this.router, event.urlAfterRedirects);
      const previous = this.activeId();
      this.activeId.set(id);
      if (id && !this.openIds().includes(id)) {
        this.openIds.update((ids) => {
          const prevIndex = previous ? ids.indexOf(previous) : -1;
          const at = prevIndex === -1 ? ids.length : prevIndex + 1;
          return [...ids.slice(0, at), id, ...ids.slice(at)];
        });
      }
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());

    // Restore / clear per user. Like VS Code, starting on the empty editor
    // reopens the drawing that was active last time.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        const saved = user ? readSaved(user.id) : { ids: [], active: null };
        this.openIds.set(saved.ids);
        if (saved.active && saved.ids.includes(saved.active) && this.isAtWelcome()) {
          void this.router.navigateByUrl(`/d/${saved.active}`);
        }
      });
    });
    effect(() => {
      const saved: SavedTabs = { ids: this.openIds(), active: this.activeId() };
      const user = untracked(this.auth.user);
      if (user) safeStorage.set(tabsKey(user.id), JSON.stringify(saved));
    });

    // Once the tree is known, drop tabs for drawings that no longer exist.
    effect(() => {
      const byId = this.explorer.byId();
      if (!this.explorer.nodes()) return;
      untracked(() => {
        const ids = this.openIds();
        const kept = ids.filter((id) => byId.get(id)?.type === 'drawing');
        if (kept.length !== ids.length) this.openIds.set(kept);
      });
    });
  }

  /** Browser URL (not router.url, which lags while the first navigation waits for login). */
  private isAtWelcome(): boolean {
    return this.location.path() === '';
  }

  open(id: string): void {
    void this.router.navigate(['/d', id]);
  }

  close(id: string): void {
    this.closeMany([id]);
  }

  closeOthers(id: string): void {
    this.closeMany(this.openIds().filter((x) => x !== id));
  }

  closeAll(): void {
    this.closeMany(this.openIds());
  }

  /** Closes tabs; if the active one goes, activates its neighbour (or the welcome page). */
  closeMany(ids: string[]): void {
    const closing = new Set(ids);
    const before = this.openIds();
    const after = before.filter((id) => !closing.has(id));
    this.openIds.set(after);

    const active = this.activeId();
    if (!active || !closing.has(active)) return;
    // Prefer the tab to the right of the old position, else the one to the left.
    const index = before.indexOf(active);
    const next =
      before.slice(index + 1).find((id) => !closing.has(id)) ??
      before
        .slice(0, index)
        .reverse()
        .find((id) => !closing.has(id));
    void this.router.navigateByUrl(next ? `/d/${next}` : '/');
  }

  /** Moves a tab to a new index (drag to reorder). */
  reorder(id: string, toIndex: number): void {
    this.openIds.update((ids) => {
      const rest = ids.filter((x) => x !== id);
      rest.splice(Math.max(0, Math.min(toIndex, rest.length)), 0, id);
      return rest;
    });
  }
}
