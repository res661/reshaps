import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import type { TileColor } from '../IconTile/IconTile';
import styles from './QuickActions.module.css';

export interface QuickAction {
  id: string;
  label: string;
  icon: LucideIcon;
  color?: TileColor;
  onClick?: () => void;
}

export interface QuickActionsProps {
  items: readonly QuickAction[];
  className?: string;
}

/** Сетка быстрых действий 3 колонки: цветная иконка, подпись 13px. */
export function QuickActions({ items, className }: QuickActionsProps) {
  return (
    <div className={cx(styles.grid, className)}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className={styles.item}
            onClick={() => {
              haptic.tap();
              item.onClick?.();
            }}
          >
            <span className={styles.icon} data-color={item.color ?? 'blue'}>
              <Icon size={26} strokeWidth={2} aria-hidden="true" />
            </span>
            <span className={styles.label}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
