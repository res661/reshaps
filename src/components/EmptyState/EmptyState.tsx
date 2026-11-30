import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { IconTile, type TileColor } from '../IconTile/IconTile';
import styles from './EmptyState.module.css';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  text?: string;
  iconColor?: TileColor;
  /** Обычно вторичная кнопка. */
  action?: ReactNode;
}

export function EmptyState({
  icon,
  title,
  text,
  iconColor = 'slate',
  action,
}: EmptyStateProps) {
  return (
    <div className={styles.root}>
      <IconTile icon={icon} color={iconColor} size="xl" />
      <h3 className={styles.title}>{title}</h3>
      {text ? <p className={styles.text}>{text}</p> : null}
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
