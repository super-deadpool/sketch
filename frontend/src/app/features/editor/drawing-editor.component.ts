import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import type { ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import { toApiRequestError } from '../../core/api/api-error';
import { PageTitleStrategy } from '../../core/layout/page-title.strategy';
import { ThemeService } from '../../core/theme/theme.service';
import { ButtonComponent, CalloutComponent, SpinnerComponent } from '../../shared/ui';
import { DrawingStore } from '../workspace/drawing.store';
import { EditorTabs } from '../workspace/editor-tabs.service';
import { ExplorerStore } from '../workspace/explorer.store';
import { ExcalidrawCanvasComponent, type SceneChange } from './excalidraw-canvas.component';
import { contentKey, toDrawingScene, toInitialData } from './scene';
import { readViewState, writeViewState } from './view-state';

/** Save this long after the last edit… */
const SAVE_DEBOUNCE_MS = 800;
/** …but at least this often while editing continuously. */
const SAVE_MAX_WAIT_MS = 4000;

type LoadState = 'loading' | 'ready' | 'not-found' | 'error';

/** Route /d/:id — one drawing in Excalidraw, autosaved to the server. */
@Component({
  selector: 'app-drawing-editor',
  imports: [ExcalidrawCanvasComponent, ButtonComponent, CalloutComponent, SpinnerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
    .center {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      height: 100%;
      padding: var(--space-6);
      color: var(--color-text-secondary);
      text-align: center;
    }
    ui-callout {
      max-width: 420px;
      text-align: left;
    }
  `,
  template: `
    @switch (state()) {
      @case ('ready') {
        <app-excalidraw-canvas
          [docKey]="loadedId()!"
          [initialData]="initialData()!"
          [theme]="theme.resolved()"
          [name]="node()?.name ?? ''"
          (sceneChange)="onSceneChange($event)"
        />
      }
      @case ('loading') {
        <div class="center"><ui-spinner [size]="20" /></div>
      }
      @case ('not-found') {
        <div class="center">
          <p>This drawing doesn't exist anymore.</p>
          <button ui-button size="sm" (click)="tabs.close(id())">Close editor</button>
        </div>
      }
      @case ('error') {
        <div class="center">
          <ui-callout tone="error">
            <p>Couldn't open this drawing. {{ errorMessage() }}</p>
            <button ui-button size="sm" (click)="open(id())">Try again</button>
          </ui-callout>
        </div>
      }
    }
  `,
})
export class DrawingEditorComponent {
  /** Route param, bound by withComponentInputBinding. */
  readonly id = input.required<string>();

  protected readonly theme = inject(ThemeService);
  protected readonly tabs = inject(EditorTabs);
  private readonly store = inject(DrawingStore);
  private readonly explorer = inject(ExplorerStore);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal('');
  protected readonly loadedId = signal<string | null>(null);
  protected readonly initialData = signal<ExcalidrawInitialDataState | null>(null);
  protected readonly node = computed(() => this.explorer.byId().get(this.id()) ?? null);

  /** Latest state Excalidraw reported for the loaded drawing. */
  private latest: SceneChange | null = null;
  private lastKey: string | null = null;
  private unsaved = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private firstUnsavedAt: number | null = null;

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.open(id));
    });

    // Tab title + reveal the file in the explorer, like VS Code.
    const pageTitle = inject(PageTitleStrategy);
    effect(() => {
      const node = this.node();
      pageTitle.set(node?.name ?? 'Drawing');
    });
    effect(() => {
      const id = this.id();
      if (this.explorer.nodes() && untracked(this.node)) {
        untracked(() => this.explorer.reveal(id));
      }
    });

    const document = inject(DOCUMENT);
    const window = document.defaultView!;
    // Cmd/Ctrl+S saves now instead of opening the browser's "Save page" dialog.
    const onKeydown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        this.flush();
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      this.flush();
      if (this.store.hasUnsaved()) e.preventDefault();
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') this.flush();
    };
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('beforeunload', onBeforeUnload);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('beforeunload', onBeforeUnload);
      this.flush();
    });
  }

  protected async open(id: string): Promise<void> {
    // Switching drawings: save the one being left first.
    this.flush();
    this.latest = null;
    this.lastKey = null;
    this.state.set('loading');
    try {
      const scene = await this.store.load(id);
      if (this.id() !== id) return; // switched again meanwhile
      this.initialData.set(toInitialData(scene, readViewState(id)));
      this.loadedId.set(id);
      this.state.set('ready');
    } catch (raw) {
      if (this.id() !== id) return;
      const err = toApiRequestError(raw);
      this.errorMessage.set(err.message);
      this.state.set(err.status === 404 ? 'not-found' : 'error');
    }
  }

  protected onSceneChange(change: SceneChange): void {
    const id = this.loadedId();
    if (!id) return;
    this.latest = change;
    const key = contentKey(change.elements, change.appState, change.files);
    // The first change after mounting is the loaded content itself.
    if (this.lastKey === null || key === this.lastKey) {
      this.lastKey = key;
      return;
    }
    this.lastKey = key;
    this.unsaved = true;
    this.store.markDirty(id);
    this.scheduleSave();
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.firstUnsavedAt ??= Date.now();
    const waited = Date.now() - this.firstUnsavedAt;
    const delay = Math.max(0, Math.min(SAVE_DEBOUNCE_MS, SAVE_MAX_WAIT_MS - waited));
    this.saveTimer = setTimeout(() => this.flush(), delay);
  }

  /** Saves pending edits right away and remembers the viewport. */
  private flush(): void {
    clearTimeout(this.saveTimer);
    const id = this.loadedId();
    const latest = this.latest;
    if (!id || !latest) return;
    const { scrollX, scrollY, zoom } = latest.appState;
    writeViewState(id, { scrollX, scrollY, zoom: zoom.value });
    if (!this.unsaved) return;
    this.unsaved = false;
    this.firstUnsavedAt = null;
    void this.store.save(id, toDrawingScene(latest.elements, latest.appState, latest.files));
  }
}
