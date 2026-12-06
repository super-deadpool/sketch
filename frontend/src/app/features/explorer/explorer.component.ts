import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { FsNode, NodeType } from '@contract';
import { isApiRequestError } from '../../core/api/api-error';
import { SidebarState } from '../../layout/sidebar-state.service';
import {
  ButtonComponent,
  CalloutComponent,
  ContextMenuComponent,
  IconComponent,
  type MenuAction,
  type MenuItem,
  ModalComponent,
} from '../../shared/ui';
import { clearViewState } from '../editor/view-state';
import { DrawingStore } from '../workspace/drawing.store';
import { EditorTabs } from '../workspace/editor-tabs.service';
import { ExplorerStore, type TreeRow } from '../workspace/explorer.store';

const DRAG_TYPE = 'application/x-sketch-node';
/** Hovering a collapsed folder this long while dragging opens it. */
const DRAG_EXPAND_MS = 600;
/** Indent guides per depth, precomputed so templates can loop over them. */
const GUIDES = Array.from({ length: 64 }, (_, depth) => Array.from({ length: depth }, (_, i) => i));

interface OpenMenu {
  x: number;
  y: number;
  items: MenuItem[];
  /** Node the menu was opened on; null = empty space (root). */
  target: FsNode | null;
}

const NEW_ITEMS: MenuItem[] = [
  { id: 'new-drawing', label: 'New Drawing…', icon: 'file-plus' },
  { id: 'new-folder', label: 'New Folder…', icon: 'folder-plus' },
];

/**
 * VS Code-style explorer: a tree of folders and drawings with inline
 * create/rename, a context menu, drag-to-move and full keyboard support
 * (arrows, Enter, F2, Delete).
 */
@Component({
  selector: 'app-explorer',
  imports: [ButtonComponent, CalloutComponent, ContextMenuComponent, IconComponent, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './explorer.component.scss',
  templateUrl: './explorer.component.html',
})
export class ExplorerComponent {
  protected readonly store = inject(ExplorerStore);
  protected readonly tabs = inject(EditorTabs);
  private readonly drawings = inject(DrawingStore);
  private readonly sidebar = inject(SidebarState);

  protected readonly guides = GUIDES;
  protected readonly rows = this.store.rows;
  protected readonly selectedId = this.store.selectedId;
  protected readonly activeDescendant = computed(() => {
    const id = this.selectedId();
    return id && this.store.byId().has(id) ? `tree-${id}` : null;
  });

  protected readonly menu = signal<OpenMenu | null>(null);
  protected readonly pendingDelete = signal<FsNode | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteOpen = computed(() => this.pendingDelete() !== null);
  protected readonly deleteText = computed(() => {
    const node = this.pendingDelete();
    if (!node) return '';
    return node.type === 'folder'
      ? `"${node.name}" and everything inside it will be deleted. This can't be undone.`
      : `"${node.name}" will be deleted. This can't be undone.`;
  });

  /** Inline name input state. */
  protected readonly inputError = signal<string | null>(null);
  private committing = false;

  protected readonly dragId = signal<string | null>(null);
  /** Folder id the dragged node would land in; '' = root. */
  protected readonly dropTarget = signal<string | null>(null);
  private dragExpandTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly tree = viewChild<ElementRef<HTMLElement>>('tree');
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    // Focus and pre-select the inline input when it appears.
    effect(() => {
      const input = this.nameInput()?.nativeElement;
      const editing = this.store.editing();
      if (!input || !editing) return;
      untracked(() => {
        this.inputError.set(null);
        if (editing.kind === 'rename') {
          input.value = this.store.byId().get(editing.id)?.name ?? '';
        }
        input.focus();
        input.select();
      });
    });

    // Keep the selected row visible (keyboard navigation, reveal).
    effect(() => {
      const id = this.activeDescendant();
      if (!id) return;
      queueMicrotask(() =>
        this.tree()?.nativeElement.querySelector(`#${id}`)?.scrollIntoView({ block: 'nearest' }),
      );
    });
  }

  protected isRenaming(row: TreeRow): boolean {
    const editing = this.store.editing();
    return row.kind === 'node' && editing?.kind === 'rename' && editing.id === row.node.id;
  }

  protected rowKey(row: TreeRow): string {
    return row.kind === 'node' ? row.node.id : `create:${row.parentId}`;
  }

  // ---- Actions ---------------------------------------------------------------

  protected newItem(type: NodeType, parentId?: string | null): void {
    this.sidebar.show();
    this.store.startCreate(type, parentId);
  }

  protected activate(node: FsNode): void {
    this.store.selectedId.set(node.id);
    if (node.type === 'folder') {
      this.store.toggle(node.id);
    } else {
      this.tabs.open(node.id);
      this.sidebar.closeMobile();
    }
  }

  /** Clicking empty space clears the selection, so "New …" targets the root. */
  protected onTreeClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.store.selectedId.set(null);
  }

  protected onRowClick(node: FsNode): void {
    this.activate(node);
    this.tree()?.nativeElement.focus({ preventScroll: true });
  }

  protected askDelete(node: FsNode): void {
    this.pendingDelete.set(node);
  }

  protected async confirmDelete(): Promise<void> {
    const node = this.pendingDelete();
    if (!node || this.deleting()) return;
    this.deleting.set(true);
    try {
      const ids = await this.store.remove(node.id);
      this.drawings.forget(ids);
      ids.forEach(clearViewState);
      this.tabs.closeMany(ids);
    } finally {
      this.deleting.set(false);
      this.pendingDelete.set(null);
      this.focusTree();
    }
  }

  protected async refresh(): Promise<void> {
    await this.store.load();
  }

  // ---- Inline create / rename -----------------------------------------------

  protected onNameKeydown(event: KeyboardEvent): void {
    event.stopPropagation(); // don't let the tree's arrow/Delete handling see typing
    if (event.key === 'Enter') {
      event.preventDefault();
      void this.commitName(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelEdit();
    }
  }

  protected onNameInput(): void {
    const editing = this.store.editing();
    const value = this.nameInput()?.nativeElement.value ?? '';
    if (!editing || !value.trim()) {
      this.inputError.set(null);
      return;
    }
    const parentId =
      editing.kind === 'create'
        ? editing.parentId
        : (this.store.byId().get(editing.id)?.parentId ?? null);
    this.inputError.set(
      this.store.validateName(value, parentId, editing.kind === 'rename' ? editing.id : undefined),
    );
  }

  /** Enter commits; blur commits too, or quietly cancels if the name is invalid. */
  protected async commitName(fromBlur: boolean): Promise<void> {
    const editing = this.store.editing();
    const value = (this.nameInput()?.nativeElement.value ?? '').trim();
    if (!editing || this.committing) return;

    const renaming = editing.kind === 'rename' ? this.store.byId().get(editing.id) : undefined;
    if (!value || (renaming && value === renaming.name)) {
      this.cancelEdit(!fromBlur);
      return;
    }
    const parentId = editing.kind === 'create' ? editing.parentId : (renaming?.parentId ?? null);
    const error = this.store.validateName(value, parentId, renaming?.id);
    if (error) {
      if (fromBlur) this.cancelEdit(false);
      else this.inputError.set(error);
      return;
    }

    this.committing = true;
    try {
      if (editing.kind === 'create') {
        const node = await this.store.create(editing.type, value, editing.parentId);
        this.store.cancelEdit();
        if (node.type === 'drawing') this.tabs.open(node.id);
      } else if (renaming) {
        await this.store.rename(renaming.id, value);
        this.store.cancelEdit();
      }
      if (!fromBlur) this.focusTree();
    } catch (err) {
      const message = isApiRequestError(err)
        ? (err.fieldErrors['name'] ?? err.message)
        : 'Something went wrong.';
      if (fromBlur) this.cancelEdit(false);
      else this.inputError.set(message);
    } finally {
      this.committing = false;
    }
  }

  private cancelEdit(refocus = true): void {
    this.store.cancelEdit();
    this.inputError.set(null);
    if (refocus) this.focusTree();
  }

  private focusTree(): void {
    queueMicrotask(() => this.tree()?.nativeElement.focus({ preventScroll: true }));
  }

  // ---- Context menu ----------------------------------------------------------

  protected openMenu(event: MouseEvent, node: FsNode | null): void {
    event.preventDefault();
    event.stopPropagation();
    if (node) this.store.selectedId.set(node.id);
    const items: MenuItem[] = !node
      ? [...NEW_ITEMS, { separator: true }, { id: 'refresh', label: 'Refresh', icon: 'refresh' }, { id: 'collapse', label: 'Collapse Folders', icon: 'chevrons-down-up' }]
      : [
          ...(node.type === 'folder'
            ? NEW_ITEMS
            : [{ id: 'open', label: 'Open', icon: 'shapes' } satisfies MenuAction]),
          { separator: true },
          { id: 'rename', label: 'Rename…', icon: 'pencil', shortcut: 'F2' },
          { id: 'delete', label: 'Delete', icon: 'trash', shortcut: 'Del', danger: true },
        ];
    this.menu.set({ x: event.clientX, y: event.clientY, items, target: node });
  }

  protected runMenuAction(action: MenuAction): void {
    const target = this.menu()?.target ?? null;
    switch (action.id) {
      case 'new-drawing':
        return this.newItem('drawing', target?.id ?? null);
      case 'new-folder':
        return this.newItem('folder', target?.id ?? null);
      case 'open':
        if (target) this.activate(target);
        return;
      case 'rename':
        if (target) this.store.startRename(target.id);
        return;
      case 'delete':
        if (target) this.askDelete(target);
        return;
      case 'refresh':
        void this.refresh();
        return;
      case 'collapse':
        this.store.collapseAll();
        return;
    }
  }

  // ---- Keyboard ----------------------------------------------------------------

  protected onTreeKeydown(event: KeyboardEvent): void {
    if (this.store.editing()) return;
    const nodeRows = this.rows().flatMap((r) => (r.kind === 'node' ? [r] : []));
    const index = nodeRows.findIndex((r) => r.node.id === this.selectedId());
    const row = nodeRows[index];
    const select = (i: number) => {
      const target = nodeRows[Math.max(0, Math.min(i, nodeRows.length - 1))];
      if (target) this.store.selectedId.set(target.node.id);
    };

    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
        select(index + 1);
        break;
      case 'ArrowUp':
        select(index === -1 ? nodeRows.length - 1 : index - 1);
        break;
      case 'Home':
        select(0);
        break;
      case 'End':
        select(nodeRows.length - 1);
        break;
      case 'ArrowRight':
        if (row?.node.type === 'folder') {
          if (!row.expanded) this.store.setExpanded(row.node.id, true);
          else if (nodeRows[index + 1]?.node.parentId === row.node.id) select(index + 1);
        }
        break;
      case 'ArrowLeft':
        if (row?.node.type === 'folder' && row.expanded) this.store.setExpanded(row.node.id, false);
        else if (row?.node.parentId) this.store.selectedId.set(row.node.parentId);
        break;
      case 'Enter':
      case ' ':
        if (row) this.activate(row.node);
        break;
      case 'F2':
        if (row) this.store.startRename(row.node.id);
        break;
      case 'Delete':
        if (row) this.askDelete(row.node);
        break;
      case 'Backspace':
        if (row && (event.metaKey || event.ctrlKey)) this.askDelete(row.node);
        else handled = false;
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  }

  // ---- Drag and drop -----------------------------------------------------------

  protected onDragStart(event: DragEvent, node: FsNode): void {
    if (this.store.editing()) {
      event.preventDefault();
      return;
    }
    this.dragId.set(node.id);
    event.dataTransfer?.setData(DRAG_TYPE, node.id);
    event.dataTransfer?.setData('text/plain', node.name);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  /** Dropping on a file means "into its folder", like VS Code. */
  protected onDragOver(event: DragEvent, node: FsNode | null): void {
    const dragId = this.dragId();
    if (!dragId) return;
    event.stopPropagation();
    const folderId = node ? (node.type === 'folder' ? node.id : node.parentId) : null;
    if (!this.store.canMove(dragId, folderId)) {
      this.setDropTarget(null);
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.setDropTarget(folderId ?? '');
  }

  protected async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const dragId = this.dragId();
    const target = this.dropTarget();
    this.onDragEnd();
    if (dragId && target !== null) await this.store.move(dragId, target || null);
  }

  protected onDragEnd(): void {
    this.dragId.set(null);
    this.setDropTarget(null);
  }

  private setDropTarget(folderId: string | null): void {
    if (this.dropTarget() === folderId) return;
    this.dropTarget.set(folderId);
    clearTimeout(this.dragExpandTimer);
    if (folderId && !this.store.expanded().has(folderId)) {
      this.dragExpandTimer = setTimeout(
        () => this.store.setExpanded(folderId, true),
        DRAG_EXPAND_MS,
      );
    }
  }

  /** Highlights the drop folder and everything shown inside it. */
  protected inDropZone(node: FsNode): boolean {
    const target = this.dropTarget();
    if (!target) return false;
    return this.store.isWithin(node.id, target);
  }
}
