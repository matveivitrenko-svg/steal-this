import { Link } from 'react-router-dom';
import { cx } from '../lib/format';

interface LogoProps {
  light?: boolean;
  className?: string;
  to?: string;
  onClick?: () => void;
}

export function Logo({ light = false, className, to = '/', onClick }: LogoProps) {
  return (
    <Link
      to={to}
      className={cx('logo', light && 'logo--light', className)}
      aria-label="STEAL this. — на главную"
      onClick={onClick}
    >
      <span className="logo__mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none">
          <path d="M16 5.5V26.5" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
          <path
            d="M16 5.5V26.5"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
            transform="rotate(60 16 16)"
          />
          <path
            d="M16 5.5V26.5"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
            transform="rotate(120 16 16)"
          />
        </svg>
      </span>
      <span className="logo__word">
        STEAL<span className="logo__this">this.</span>
      </span>
    </Link>
  );
}
