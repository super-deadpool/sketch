import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  linkedSignal,
  output,
  viewChildren,
} from '@angular/core';
import { IconComponent, type IconName } from './icon.component';

export interface MenuAction {
  id: string;
  label: string;
  icon?: IconName;
  /** Shown right-aligned, e.g. "F2". */
  shortcut?: string;
  danger?: boolean;
}
export type MenuItem = MenuAction | { separator: true };

export function isMenuAction(item: MenuItem): item is MenuAction {
  return !('separator' in item);
}

/**
 * Floating menu at a viewport position (right-click menus).
 *
 *   @if (menu(); as m) {
 *     <ui-context-menu [items]="m.items" [x]="m.x" [y]="m.y"
 *                      (action)="run($event)" (closed)="menu.set(null)" />
 *   }
 *
 * Closes on outside pointerdown, Escape, blur, resize and scroll; arrow keys move
 * between items. Focus returns to the previously focused element on close.
 */
@Component({
  selector: 'ui-context-menu',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'menu',
    '[style.left.px]': 'pos().x',
    '[style.top.px]': 'pos().y',
    '(keydown)': 'onKeydown($event)',
    '(contextmenu)': '$event.preventDefault()',
  },
  styles: `
    :host {
      position: fixed;
      z-index: var(--z-menu);
      display: flex;
      flex-direction: column;
      min-width: 200px;
      padding: var(--space-1);
      background: var(--color-bg-elevated);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-md);
      animation: menu-in var(--duration-fast) var(--ease-out);
    }
    .item {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      height: 28px;
      padding: 0 var(--space-2);
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--color-text);
      font-size: var(--text-sm);
      text-align: left;
      &:hover,
      &:focus-visible {
        outline: none;
        background: var(--color-bg-hover);
      }
      &.danger {
        color: var(--color-danger);
      }
    }
    .label {
      flex: 1;
    }
    .shortcut {
      color: var(--color-text-tertiary);
      font-size: var(--text-xs);
    }
    .separator {
      height: 1px;
      margin: var(--space-1) 0;
      background: var(--color-divider);
    }
    @keyframes menu-in {
      from {
        opacity: 0;
        transform: scale(0.98);
      }
    }
  `,
  template: `
    @for (item of items(); track $index) {
      @if (isAction(item)) {
        <button
          #entry
          type="button"
          role="menuitem"
          class="item"
          [class.danger]="item.danger"
          (click)="choose(item)"
        >
          @if (item.icon) {
            <ui-icon [name]="item.icon" [size]="15" [strokeWidth]="1.75" />
          }
          <span class="label">{{ item.label }}</span>
          @if (item.shortcut) {
            <span class="shortcut">{{ item.shortcut }}</span>
          }
        </button>
      } @else {
        <div class="separator" role="separator"></div>
      }
    }
  `,
})
export class ContextMenuComponent {
  readonly items = input.required<MenuItem[]>();
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  readonly action = output<MenuAction>();
  readonly closed = output<void>();

  protected readonly isAction = isMenuAction;
  protected readonly pos = linkedSignal(() => ({ x: this.x(), y: this.y() }));
  private readonly entries = viewChildren<ElementRef<HTMLButtonElement>>('entry');

  constructor() {
    const document = inject(DOCUMENT);
    const window = document.defaultView!;
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    afterNextRender(() => {
      // Keep the menu inside the viewport.
      const rect = host.getBoundingClientRect();
      this.pos.set({
        x: Math.max(4, Math.min(this.x(), window.innerWidth - rect.width - 4)),
        y: Math.max(4, Math.min(this.y(), window.innerHeight - rect.height - 4)),
      });
      this.entries()[0]?.nativeElement.focus();
    });

    const close = () => this.closed.emit();
    const onPointerDown = (e: PointerEvent) => {
      if (!host.contains(e.target as Node)) close();
    };
    // Capture, so it runs before whatever was clicked reopens a menu.
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', close, true);
      if (host.contains(document.activeElement)) previouslyFocused?.focus();
    });
  }

  protected choose(item: MenuAction): void {
    // Action first: handlers may read state that `closed` clears.
    this.action.emit(item);
    this.closed.emit();
  }

  protected onKeydown(event: KeyboardEvent): void {
    const buttons = this.entries().map((e) => e.nativeElement);
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const focusAt = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    switch (event.key) {
      case 'Escape':
      case 'Tab':
        event.preventDefault();
        this.closed.emit();
        break;
      case 'ArrowDown':
        event.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(-1);
        break;
    }
  }
}
