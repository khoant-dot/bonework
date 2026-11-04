import type { ButtonHTMLAttributes } from 'react';
import { UiIcon, type UiIconName } from './icons';

/** An icon-only button. The label is its accessible name (kept as hidden text) and its tooltip. */
export function IconButton({ icon, label, className, title, ...rest }:
  { icon: UiIconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`icon-btn${className ? ` ${className}` : ''}`} title={title ?? label} {...rest}>
    <UiIcon name={icon} /><span className="sr-only">{label}</span>
  </button>;
}
