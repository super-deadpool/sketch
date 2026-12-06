import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { DrawingScene } from '@contract';
import { ApiService } from '../../core/api/api.service';
import { toApiRequestError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/toast/toast.service';
import { ExplorerStore } from './explorer.store';

/**
 * saved   — server has the latest content
 * dirty   — edited, save not sent yet (the editor debounces)
 * saving  — request in flight
 * error   — last save failed; retry() resends it
 */
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

/**
 * Drawing content: a cache of loaded scenes (so switching tabs is instant)
 * and a per-drawing save queue that never runs two saves of the same drawing
 * at once and always ends with the latest content.
 */
@Injectable({ providedIn: 'root' })
export class DrawingStore {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly explorer = inject(ExplorerStore);

  private readonly cache = new Map<string, DrawingScene | null>();
  /** Latest unsent content per drawing. */
  private readonly pending = new Map<string, DrawingScene>();
  /** Content of a failed save, kept for retry(). */
  private readonly failed = new Map<string, DrawingScene>();
  private readonly inflight = new Set<string>();
  /** Last content the server confirmed, to skip no-op saves. */
  private readonly lastSaved = new Map<string, string>();
  private readonly forgotten = new Set<string>();

  private readonly _status = signal<Record<string, SaveStatus>>({});
  readonly status = this._status.asReadonly();
  readonly hasUnsaved = computed(() =>
    Object.values(this._status()).some((s) => s !== 'saved'),
  );

  constructor() {
    // Only a *different* user clears state: if the session merely expired
    // mid-edit, a failed save survives re-login and can still be retried.
    const auth = inject(AuthService);
    let ownerId: string | null = null;
    effect(() => {
      const id = auth.user()?.id;
      if (!id || id === ownerId) return;
      if (ownerId) untracked(() => this.reset());
      ownerId = id;
    });
  }

  statusOf(id: string): SaveStatus {
    return this._status()[id] ?? 'saved';
  }

  /** Cached scene if we have one, otherwise fetched. null = never saved (empty). */
  async load(id: string): Promise<DrawingScene | null> {
    if (this.cache.has(id)) return this.cache.get(id) ?? null;
    const { scene } = await firstValueFrom(this.api.request('GET /api/drawings/:id', { id }));
    // A save may have started while we were fetching; the cache then wins.
    if (!this.cache.has(id)) this.cache.set(id, scene);
    return this.cache.get(id) ?? null;
  }

  /** The editor calls this on every content change, before its debounced save(). */
  markDirty(id: string): void {
    if (this.statusOf(id) !== 'dirty') this.setStatus(id, 'dirty');
  }

  /** Queues content for saving; returns when this drawing has no save left in flight. */
  async save(id: string, scene: DrawingScene): Promise<void> {
    if (this.forgotten.has(id)) return; // deleted while the editor was closing
    this.cache.set(id, scene);
    this.pending.set(id, scene);
    this.failed.delete(id);
    if (this.statusOf(id) !== 'saving') this.setStatus(id, 'saving');
    if (!this.inflight.has(id)) await this.drain(id);
  }

  retry(id: string): void {
    const scene = this.failed.get(id);
    if (scene) void this.save(id, scene);
  }

  /** Drop everything about deleted drawings (pending saves would 404). */
  forget(ids: string[]): void {
    for (const id of ids) {
      this.forgotten.add(id);
      this.cache.delete(id);
      this.pending.delete(id);
      this.failed.delete(id);
      this.lastSaved.delete(id);
    }
    this._status.update((all) => {
      const next = { ...all };
      for (const id of ids) delete next[id];
      return next;
    });
  }

  private async drain(id: string): Promise<void> {
    this.inflight.add(id);
    try {
      let scene: DrawingScene | undefined;
      while ((scene = this.pending.get(id))) {
        this.pending.delete(id);
        const json = JSON.stringify(scene);
        if (json === this.lastSaved.get(id)) continue;
        try {
          const res = await firstValueFrom(
            this.api.request('PUT /api/drawings/:id', { id }, { scene }),
          );
          this.lastSaved.set(id, json);
          this.explorer.touch(id, res.updatedAt);
        } catch (raw) {
          if (this.forgotten.has(id)) return;
          // Newer content queued meanwhile? Try that instead of reporting.
          if (this.pending.has(id)) continue;
          this.failed.set(id, scene);
          this.setStatus(id, 'error');
          const err = toApiRequestError(raw);
          // 401 / 5xx / network are already reported by the error interceptor.
          if (err.status >= 400 && err.status < 500 && err.status !== 401) {
            this.toast.error(err.message);
          }
          return;
        }
      }
      if (this.forgotten.has(id)) return;
      // Edits made during the save keep it dirty; the editor saves them next.
      if (this.statusOf(id) === 'saving') this.setStatus(id, 'saved');
    } finally {
      this.inflight.delete(id);
    }
  }

  private setStatus(id: string, status: SaveStatus): void {
    this._status.update((all) => ({ ...all, [id]: status }));
  }

  private reset(): void {
    this.cache.clear();
    this.pending.clear();
    this.failed.clear();
    this.lastSaved.clear();
    this._status.set({});
  }
}
