import { memo, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Star } from 'lucide-react';
import './ds.css';

const cx = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

/* ---------- Button ---------- */
export type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'ghost' | 'outline';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  leftIcon?: ReactNode;
}

export function Button({ variant = 'primary', size = 'md', block, leftIcon, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, block && 'btn--block', className)}
      {...rest}
    >
      {leftIcon}
      {children}
    </button>
  );
}

/** Same look as Button, rendered as a link (e.g. "Itinéraire"). */
export function ButtonLink({
  variant = 'primary',
  size = 'md',
  block,
  className,
  children,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & Pick<ButtonProps, 'variant' | 'size' | 'block'>) {
  return (
    <a className={cx('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, block && 'btn--block', className)} {...rest}>
      {children}
    </a>
  );
}

/* ---------- Input ---------- */
export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export function Input({ label, hint, error, leftIcon, rightIcon, id, className, ...rest }: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  return (
    <div className={cx('field', error && 'field--error', className)}>
      {label && (
        <label className="field__label" htmlFor={inputId}>
          {label}
        </label>
      )}
      <div className="field__control">
        {leftIcon && <span className="field__icon">{leftIcon}</span>}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? hintId : undefined}
          aria-label={label ? undefined : rest.placeholder}
          {...rest}
        />
        {rightIcon && <span className="field__icon">{rightIcon}</span>}
      </div>
      {(hint || error) && (
        <span id={hintId} className="field__hint" role={error ? 'alert' : undefined}>
          {error || hint}
        </span>
      )}
    </div>
  );
}

/* ---------- Switch ---------- */
export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}

export const Switch = memo(function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!checked)}
    >
      <span className="switch__thumb" />
    </button>
  );
});

/* ---------- Badge ---------- */
export function Badge({ tone = 'neutral', dot, children }: { tone?: 'neutral' | 'success' | 'brand' | 'warning'; dot?: boolean; children: ReactNode }) {
  return (
    <span className={cx('badge', `badge--${tone}`)}>
      {dot && <span className="badge__dot" />}
      {children}
    </span>
  );
}

/* ---------- Tag ---------- */
export function Tag({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>;
}

/* ---------- Avatar ---------- */
const AVATAR_SIZES = { sm: 32, md: 40, lg: 48, xl: 72 } as const;
export function Avatar({ name, size = 'md' }: { name: string; size?: keyof typeof AVATAR_SIZES }) {
  const dim = AVATAR_SIZES[size];
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span className="avatar" style={{ width: dim, height: dim, fontSize: dim * 0.36 }} aria-hidden>
      {initials || '?'}
    </span>
  );
}

/* ---------- Chip ---------- */
export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  size?: 'md' | 'lg';
  variant?: 'default' | 'floating' | 'strong' | 'soft';
}
export const Chip = memo(function Chip({ active = false, size = 'md', variant = 'default', className, children, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cx('chip', size === 'lg' && 'chip--lg', variant !== 'default' && `chip--${variant}`, className)}
      {...rest}
    >
      {children}
    </button>
  );
});

/* ---------- PillSelect ---------- */
export interface PillSelectProps<T extends string> extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'size'> {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  tone?: 'neutral' | 'brand';
  size?: 'md' | 'lg';
  label: string;
}
export function PillSelect<T extends string>({ value, options, onChange, tone = 'neutral', size = 'md', label, ...rest }: PillSelectProps<T>) {
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <span className={cx('pill-select', tone === 'brand' && 'pill-select--brand', size === 'lg' && 'pill-select--lg')}>
      {current} ▾
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}

/* ---------- FavoriteStar ---------- */
export const FavoriteStar = memo(function FavoriteStar({
  active,
  onToggle,
  size = 20,
  label,
}: {
  active: boolean;
  onToggle: () => void;
  size?: number;
  label: string;
}) {
  return (
    <button
      type="button"
      className="icon-btn icon-btn--sm star"
      aria-pressed={active}
      aria-label={active ? `Retirer ${label} des favoris` : `Ajouter ${label} aux favoris`}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onToggle();
      }}
    >
      <Star size={size} fill={active ? 'currentColor' : 'none'} strokeWidth={2} />
    </button>
  );
});
