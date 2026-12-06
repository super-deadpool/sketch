import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { Excalidraw } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
  ExcalidrawProps,
} from '@excalidraw/excalidraw/types';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

export interface SceneChange {
  elements: readonly ExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles;
}

const STYLESHEET_ID = 'excalidraw-styles';

/**
 * Excalidraw's stylesheet is a separate, non-injected bundle (angular.json) so
 * it only loads with the editor instead of with the app shell.
 */
function ensureStylesheet(document: Document): void {
  if (document.getElementById(STYLESHEET_ID)) return;
  const link = document.createElement('link');
  link.id = STYLESHEET_ID;
  link.rel = 'stylesheet';
  link.href = 'excalidraw.css';
  document.head.appendChild(link);
}

const UI_OPTIONS: ExcalidrawProps['UIOptions'] = {
  canvasActions: {
    // Saving is automatic; the app controls the theme.
    saveToActiveFile: false,
    toggleTheme: null,
  },
};

/**
 * Hosts the Excalidraw React component. Changing `docKey` remounts it with the
 * current `initialData` (a fresh canvas and undo history per drawing); theme and
 * name update in place.
 */
@Component({
  selector: 'app-excalidraw-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
    }
  `,
  template: '',
})
export class ExcalidrawCanvasComponent {
  readonly docKey = input.required<string>();
  /** Read when docKey changes; later changes are ignored. */
  readonly initialData = input.required<ExcalidrawInitialDataState>();
  readonly theme = input<'light' | 'dark'>('light');
  /** Used as the default file name when exporting. */
  readonly name = input('');
  /** Fires on every Excalidraw state change (often — keep handlers cheap). */
  readonly sceneChange = output<SceneChange>();

  constructor() {
    ensureStylesheet(inject(DOCUMENT));
    const root = createRoot(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);

    const onChange: ExcalidrawProps['onChange'] = (elements, appState, files) =>
      this.sceneChange.emit({ elements, appState, files });

    effect(() => {
      const props: ExcalidrawProps & { key: string } = {
        key: this.docKey(),
        initialData: untracked(this.initialData),
        theme: this.theme(),
        name: this.name(),
        onChange,
        UIOptions: UI_OPTIONS,
      };
      root.render(createElement(Excalidraw, props));
    });

    inject(DestroyRef).onDestroy(() => root.unmount());
  }
}
