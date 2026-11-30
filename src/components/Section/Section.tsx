import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './Section.module.css';

export interface SectionProps {
  /** Мелкая подпись над карточкой. Без CAPS. */
  title?: string;
  /** Пояснение под карточкой. */
  footer?: string;
  children: ReactNode;
  className?: string;
}

/** Карточка-список: ячейки разделяются тонкой линией (см. Cell). */
export function Section({ title, footer, children, className }: SectionProps) {
  return (
    <section className={cx(styles.section, className)}>
      {title ? <h2 className={styles.title}>{title}</h2> : null}
      <div className={styles.body}>{children}</div>
      {footer ? <p className={styles.footer}>{footer}</p> : null}
    </section>
  );
}
