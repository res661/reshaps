import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import { Badge, type BadgeTone } from '../Badge/Badge';
import { IconTile, type TileColor } from '../IconTile/IconTile';
import styles from './Cell.module.css';

export interface CellProps {
  icon?: LucideIcon;
  iconColor?: TileColor;
  title: string;
  subtitle?: string;
  value?: string;
  badge?: number | string;
  badgeTone?: BadgeTone;
  /** Switch, Checkbox-иконка, стрелка выбора и т.п. */
  accessory?: ReactNode;
  /** По умолчанию — есть, если строка кликабельна и нет accessory. */
  chevron?: boolean;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Строка списка: 56px, плитка 36×36, заголовок 16px, значение --hint.
 * Вся строка кликабельна. Разделитель рисуется у всех, кроме первой.
 */
export function Cell({
  icon,
  iconColor = 'blue',
  title,
  subtitle,
  value,
  badge,
  badgeTone,
  accessory,
  chevron,
  onClick,
  danger = false,
  disabled = false,
  className,
}: CellProps) {
  const interactive = Boolean(onClick) && !disabled;
  const showChevron = chevron ?? (interactive && !accessory);

  const handleClick = () => {
    if (!interactive) return;
    haptic.tap();
    onClick?.();
  };

  const content = (
    <>
      {icon ? <IconTile icon={icon} color={iconColor} /> : null}
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {subtitle ? <span className={styles.subtitle}>{subtitle}</span> : null}
      </span>
      {value ? <span className={styles.value}>{value}</span> : null}
      {badge !== undefined ? <Badge count={badge} tone={badgeTone} /> : null}
      {accessory ? <span className={styles.accessory}>{accessory}</span> : null}
      {showChevron ? (
        <ChevronRight
          size={18}
          strokeWidth={2.2}
          className={styles.chevron}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const rootClassName = cx(
    styles.cell,
    danger && styles.danger,
    disabled && styles.disabled,
    className,
  );

  // Кнопка — только когда внутри нет интерактивных элементов (Switch).
  if (interactive && !accessory) {
    return (
      <button
        type="button"
        className={rootClassName}
        data-icon={icon ? 'true' : 'false'}
        onClick={handleClick}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={rootClassName}
      data-clickable={interactive || undefined}
      data-icon={icon ? 'true' : 'false'}
      aria-disabled={disabled || undefined}
      onClick={interactive ? handleClick : undefined}
    >
      {content}
    </div>
  );
}
