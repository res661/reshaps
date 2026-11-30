import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import styles from './PromoRow.module.css';

export type PromoGradient = 'blue' | 'purple' | 'pink' | 'green' | 'orange';

export interface PromoItem {
  id: string;
  title: string;
  icon?: LucideIcon;
  gradient?: PromoGradient;
  onClick?: () => void;
}

export interface PromoRowProps {
  items: readonly PromoItem[];
  /** Выехать за отступ страницы: скролл от края до края. */
  bleed?: boolean;
  className?: string;
}

/** Плитки 100×110 с градиентом и белой подписью — как stories в Tribute. */
export function PromoRow({ items, bleed = true, className }: PromoRowProps) {
  return (
    <div className={cx(styles.row, bleed && styles.bleed, className)}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className={styles.item}
            data-gradient={item.gradient ?? 'blue'}
            onClick={() => {
              haptic.tap();
              item.onClick?.();
            }}
          >
            <span className={styles.glow} aria-hidden="true" />
            {Icon ? <Icon size={26} strokeWidth={2} className={styles.icon} aria-hidden="true" /> : null}
            <span className={styles.title}>{item.title}</span>
          </button>
        );
      })}
    </div>
  );
}
