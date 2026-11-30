import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import styles from './Chips.module.css';

export interface ChipItem {
  id: string;
  label: string;
}

export interface ChipsProps {
  items: readonly ChipItem[];
  value: string;
  onChange: (id: string) => void;
  /** Подпись группы для скринридера. */
  ariaLabel?: string;
  /** Выехать за отступ страницы для горизонтального скролла от края до края. */
  bleed?: boolean;
  /** Для чипов поверх карточки/шторки: неактивные получают более заметный фон. */
  raised?: boolean;
  className?: string;
}

export function Chips({
  items,
  value,
  onChange,
  ariaLabel,
  bleed = false,
  raised = false,
  className,
}: ChipsProps) {
  return (
    <div
      className={cx(styles.row, bleed && styles.bleed, raised && styles.raised, className)}
      role="group"
      aria-label={ariaLabel}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            className={cx(styles.chip, active && styles.active)}
            onClick={() => {
              if (active) return;
              haptic.selection();
              onChange(item.id);
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
