import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { FsNode, NodeType } from '@contract';
import { ApiService } from '../../core/api/api.service';
import { type ApiRequestError, toApiRequestError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/toast/toast.service';
import { safeStorage } from '../../core/utils/storage';

/** Inline input in the tree: a new entry being named, or an existing one renamed. */
export type EditingState =
  | { kind: 'create'; type: NodeType; parentId: string | null }
  | { kind: 'rename'; id: string };

export type TreeRow =
  | { kind: 'node'; node: FsNode; depth: number; expanded: boolean }
  | { kind: 'create'; type: NodeType; parentId: string | null; depth: number };

const ROOT = '';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** VS Code order: folders first, then natural name order ("2" before "10"). */
function compareNodes(a: FsNode, b: FsNode): number {
  if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
  return collator.compare(a.name, b.name);
}

const expandedKey = (userId: string) => `sketch.expanded.${userId}`;

/** The user's folders and drawings, plus the explorer's view state. */
@Injectable({ providedIn: 'root' })
export class ExplorerStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  private readonly _nodes = signal<FsNode[] | null>(null);
  /** null until the first load completes. */
  readonly nodes = this._nodes.asReadonly();
  readonly loading = signal(false);
  readonly error = signal<ApiRequestError | null>(null);

  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly selectedId = signal<string | null>(null);
  readonly editing = signal<EditingState | null>(null);

  readonly byId = computed(() => new Map((this._nodes() ?? []).map((n) => [n.id, n])));

  private readonly childrenOf = computed(() => {
    const map = new Map<string, FsNode[]>();
    for (const node of this._nodes() ?? []) {
      const key = node.parentId ?? ROOT;
      const list = map.get(key);
      if (list) list.push(node);
      else map.set(key, [node]);
    }
    for (const list of map.values()) list.sort(compareNodes);
    return map;
  });

  /** Visible rows, depth-first through expanded folders. */
  readonly rows = computed<TreeRow[]>(() => {
    const children = this.childrenOf();
    const expanded = this.expanded();
    const editing = this.editing();
    const rows: TreeRow[] = [];
    const walk = (parentId: string | null, depth: number) => {
      if (editing?.kind === 'create' && editing.parentId === parentId) {
        rows.push({ kind: 'create', type: editing.type, parentId, depth });
      }
      for (const node of children.get(parentId ?? ROOT) ?? []) {
        const open = node.type === 'folder' && expanded.has(node.id);
        rows.push({ kind: 'node', node, depth, expanded: open });
        if (open) walk(node.id, depth + 1);
      }
    };
    walk(null, 0);
    return rows;
  });

  readonly isEmpty = computed(() => this._nodes()?.length === 0);

  constructor() {
    // Load for whoever is logged in; clear on logout.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (user) {
          this.expanded.set(new Set(JSON.parse(safeStorage.get(expandedKey(user.id)) ?? '[]')));
          void this.load();
        } else {
          this.reset();
        }
      });
    });
    effect(() => {
      const expanded = this.expanded();
      const user = untracked(this.auth.user);
      if (user) safeStorage.set(expandedKey(user.id), JSON.stringify([...expanded]));
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const { nodes } = await firstValueFrom(this.api.request('GET /api/nodes'));
      this._nodes.set(nodes);
      // Forget expanded folders that no longer exist.
      const ids = new Set(nodes.map((n) => n.id));
      this.expanded.update((set) => new Set([...set].filter((id) => ids.has(id))));
    } catch (err) {
      this.error.set(toApiRequestError(err));
    } finally {
      this.loading.set(false);
    }
  }

  private reset(): void {
    this._nodes.set(null);
    this.error.set(null);
    this.selectedId.set(null);
    this.editing.set(null);
    this.expanded.set(new Set());
  }

  // ---- Tree view state -------------------------------------------------------

  toggle(id: string): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  setExpanded(id: string, open: boolean): void {
    if (this.expanded().has(id) === open) return;
    this.toggle(id);
  }

  collapseAll(): void {
    this.expanded.set(new Set());
  }

  /** Folders from the root down to (not including) the node. */
  ancestors(id: string): FsNode[] {
    const byId = this.byId();
    const chain: FsNode[] = [];
    let parentId = byId.get(id)?.parentId ?? null;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent) break;
      chain.unshift(parent);
      parentId = parent.parentId;
    }
    return chain;
  }

  /** Expands the node's folders and selects it (like VS Code's auto-reveal). */
  reveal(id: string): void {
    const ancestors = this.ancestors(id);
    if (ancestors.some((a) => !this.expanded().has(a.id))) {
      this.expanded.update((set) => new Set([...set, ...ancestors.map((a) => a.id)]));
    }
    this.selectedId.set(id);
  }

  /** True if `id` is `folderId` or somewhere inside it. */
  isWithin(id: string, folderId: string): boolean {
    let cursor: string | null = id;
    while (cursor) {
      if (cursor === folderId) return true;
      cursor = this.byId().get(cursor)?.parentId ?? null;
    }
    return false;
  }

  canMove(id: string, parentId: string | null): boolean {
    const node = this.byId().get(id);
    if (!node || node.parentId === parentId) return false;
    return parentId === null || !this.isWithin(parentId, id);
  }

  // ---- Inline create / rename -----------------------------------------------

  /** Where "New …" goes: into the selected folder, or next to the selected file. */
  private defaultParent(): string | null {
    const selected = this.byId().get(this.selectedId() ?? '');
    if (!selected) return null;
    return selected.type === 'folder' ? selected.id : selected.parentId;
  }

  startCreate(type: NodeType, parentId: string | null = this.defaultParent()): void {
    if (parentId) {
      // The input renders inside the folder, so it must be open.
      this.reveal(parentId);
      this.setExpanded(parentId, true);
    }
    this.editing.set({ kind: 'create', type, parentId });
  }

  startRename(id: string): void {
    this.selectedId.set(id);
    this.editing.set({ kind: 'rename', id });
  }

  cancelEdit(): void {
    this.editing.set(null);
  }

  /** Client-side check mirroring the server rules; null if the name is OK. */
  validateName(raw: string, parentId: string | null, exceptId?: string): string | null {
    const name = raw.trim();
    if (!name) return 'A file or folder name must be provided.';
    if (name.length > 100) return 'Name must be at most 100 characters.';
    if (/[\\/]/.test(name)) return 'Name can’t contain / or \\.';
    if (name === '.' || name === '..') return 'Name can’t be . or ..';
    const lower = name.toLowerCase();
    const clash = (this.childrenOf().get(parentId ?? ROOT) ?? []).some(
      (n) => n.id !== exceptId && n.name.toLowerCase() === lower,
    );
    return clash
      ? `A file or folder ${name} already exists at this location. Please choose a different name.`
      : null;
  }

  /** Throws ApiRequestError so the inline input can show it. */
  async create(type: NodeType, name: string, parentId: string | null): Promise<FsNode> {
    const { node } = await firstValueFrom(
      this.api.request('POST /api/nodes', { type, name: name.trim(), parentId }),
    );
    this._nodes.update((list) => [...(list ?? []), node]);
    this.selectedId.set(node.id);
    return node;
  }

  /** Throws ApiRequestError so the inline input can show it. */
  async rename(id: string, name: string): Promise<void> {
    const { node } = await firstValueFrom(
      this.api.request('PATCH /api/nodes/:id', { id }, { name: name.trim() }),
    );
    this.replace(node);
  }

  /** Drag-and-drop move. Errors are toasted; returns whether it worked. */
  async move(id: string, parentId: string | null): Promise<boolean> {
    if (!this.canMove(id, parentId)) return false;
    try {
      const { node } = await firstValueFrom(
        this.api.request('PATCH /api/nodes/:id', { id }, { parentId }),
      );
      this.replace(node);
      if (parentId) this.setExpanded(parentId, true);
      this.selectedId.set(id);
      return true;
    } catch (err) {
      this.reportError(err);
      return false;
    }
  }

  /** Deletes the node and everything inside it; returns the deleted ids. */
  async remove(id: string): Promise<string[]> {
    try {
      const { deletedIds } = await firstValueFrom(
        this.api.request('DELETE /api/nodes/:id', { id }),
      );
      const gone = new Set(deletedIds);
      this._nodes.update((list) => (list ?? []).filter((n) => !gone.has(n.id)));
      this.expanded.update((set) => new Set([...set].filter((x) => !gone.has(x))));
      if (gone.has(this.selectedId() ?? '')) this.selectedId.set(null);
      return deletedIds;
    } catch (err) {
      this.reportError(err);
      return [];
    }
  }

  /** Records a content save (keeps "recent drawings" ordering current). */
  touch(id: string, updatedAt: string): void {
    this._nodes.update((list) => (list ?? []).map((n) => (n.id === id ? { ...n, updatedAt } : n)));
  }

  private replace(node: FsNode): void {
    this._nodes.update((list) => (list ?? []).map((n) => (n.id === node.id ? node : n)));
  }

  private reportError(raw: unknown): void {
    const err = toApiRequestError(raw);
    // 401 / 5xx / network are already handled by the error interceptor.
    if (err.status >= 400 && err.status < 500 && err.status !== 401) this.toast.error(err.message);
    if (err.status === 404) void this.load();
  }
}
