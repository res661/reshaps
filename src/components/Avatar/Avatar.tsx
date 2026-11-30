import { cx } from '../../lib/cx';
import type { TileColor } from '../IconTile/IconTile';
import styles from './Avatar.module.css';

export interface AvatarProps {
  src?: string;
  name?: string;
  size?: number;
  color?: TileColor;
  className?: string;
}

function getInitials(name?: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  if (parts.length === 0) return '?';
  return parts.map((part) => part.charAt(0).toUpperCase()).join('');
}

export function Avatar({ src, name, size = 40, color = 'purple', className }: AvatarProps) {
  return (
    <span
      className={cx(styles.avatar, className)}
      data-color={color}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      aria-hidden="true"
    >
      {src ? (
        <img className={styles.image} src={src} alt="" loading="lazy" />
      ) : (
        getInitials(name)
      )}
    </span>
  );
}
