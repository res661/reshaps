import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import styles from './IconTile.module.css';

export type TileColor =
  | 'blue'
  | 'red'
  | 'purple'
  | 'green'
  | 'orange'
  | 'cyan'
  | 'pink'
  | 'slate';

export type TileSize = 'sm' | 'md' | 'lg' | 'xl';

const ICON_SIZE: Record<TileSize, number> = {
  sm: 16,
  md: 20,
  lg: 24,
  xl: 28,
};

export interface IconTileProps {
  icon: LucideIcon;
  color?: TileColor;
  size?: TileSize;
  className?: string;
}

/** Цветная плитка с белой иконкой: 36×36 / radius 10 по умолчанию. */
export function IconTile({
  icon: Icon,
  color = 'blue',
  size = 'md',
  className,
}: IconTileProps) {
  return (
    <span
      className={cx(styles.tile, className)}
      data-color={color}
      data-size={size}
      aria-hidden="true"
    >
      <Icon size={ICON_SIZE[size]} strokeWidth={2} />
    </span>
  );
}
