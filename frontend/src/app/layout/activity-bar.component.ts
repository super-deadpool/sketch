import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AuthService } from '../core/auth/auth.service';
import { ThemeService, type ThemePreference } from '../core/theme/theme.service';
import {
  ContextMenuComponent,
  IconComponent,
  type IconName,
  type MenuItem,
} from '../shared/ui';
import { SidebarState } from './sidebar-state.service';

const THEME_META: Record<ThemePreference, { label: string; icon: IconName }> = {
  system: { label: 'System', icon: 'monitor' },
  light: { label: 'Light', icon: 'sun' },
  dark: { label: 'Dark', icon: 'moon' },
};

/** VS Code's leftmost strip: view switcher on top, settings/account at the bottom. */
@Component({
  selector: 'app-activity-bar',
  imports: [ContextMenuComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'toolbar', 'aria-orientation': 'vertical', 'aria-label': 'Activity bar' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: var(--activitybar-width);
      flex-shrink: 0;
      background: var(--color-bg-sidebar);
      box-shadow: inset -1px 0 0 var(--color-divider);
    }
    .action {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: var(--activitybar-width);
      height: var(--activitybar-width);
      border: none;
      background: none;
      color: var(--color-text-tertiary);
      transition: color var(--duration-fast);
      &:hover,
      &.active {
        color: var(--color-text);
      }
      // VS Code marks the active view with a bar on the left edge.
      &.active::before {
        content: '';
        position: absolute;
        inset: 0 auto 0 0;
        width: 2px;
        background: var(--color-accent);
      }
    }
    .spacer {
      flex: 1;
    }
  `,
  template: `
    <button
      type="button"
      class="action"
      [class.active]="sidebar.visible()"
      [attr.aria-pressed]="sidebar.visible()"
      aria-label="Explorer"
      title="Explorer (⌘B / Ctrl+B)"
      (click)="sidebar.toggle()"
    >
      <ui-icon name="files" [size]="24" [strokeWidth]="1.5" />
    </button>
    <div class="spacer"></div>
    <button
      type="button"
      class="action"
      [attr.aria-label]="'Theme: ' + themeMeta().label"
      [title]="'Theme: ' + themeMeta().label + ' (click to change)'"
      (click)="theme.cycle()"
    >
      <ui-icon [name]="themeMeta().icon" [size]="22" [strokeWidth]="1.5" />
    </button>
    <button
      type="button"
      class="action"
      aria-label="Account"
      aria-haspopup="menu"
      [title]="auth.user()?.username ?? 'Account'"
      (click)="openAccount($event)"
    >
      <ui-icon name="user" [size]="24" [strokeWidth]="1.5" />
    </button>

    @if (accountMenu(); as m) {
      <ui-context-menu
        [items]="accountItems()"
        [x]="m.x"
        [y]="m.y"
        (action)="auth.logout()"
        (closed)="accountMenu.set(null)"
      />
    }
  `,
})
export class ActivityBarComponent {
  protected readonly sidebar = inject(SidebarState);
  protected readonly theme = inject(ThemeService);
  protected readonly auth = inject(AuthService);

  protected readonly themeMeta = computed(() => THEME_META[this.theme.preference()]);
  protected readonly accountMenu = signal<{ x: number; y: number } | null>(null);
  protected readonly accountItems = computed<MenuItem[]>(() => [
    { id: 'logout', label: `Log out (${this.auth.user()?.username ?? ''})`, icon: 'log-out' },
  ]);

  protected openAccount(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.accountMenu.set({ x: rect.right + 4, y: rect.bottom });
  }
}
