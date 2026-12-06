import { useI18n } from './i18n';

export type BrandLogoVariant = 'full' | 'mark' | 'app-icon';
export type BrandLogoSize = 'sm' | 'md' | 'lg';

const MARK_SIZES: Record<BrandLogoSize, number> = {
  sm: 22,
  md: 36,
  lg: 46,
};

function ShieldGlyph({
  size,
  inverted = false,
}: {
  size: number;
  inverted?: boolean;
}) {
  const primaryFill = inverted ? '#FFFFFF' : 'var(--brand-shield-body, #0B2545)';
  const blueFill = 'var(--brand-blue, #2575FC)';
  const mintFill = 'var(--brand-mint, #34D3B4)';

  return (
    <svg
      className="brand-shield-svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      {/* Left & bottom isometric S-shield structure */}
      <path
        d="M32 7L12 16.8V30.8C12 33.7 13.6 36.4 16.2 37.8L36.8 48.2L32 50.6L12.4 40.6C13.6 48.1 21.1 54.4 32 59V51.4L45.2 44.7C47.9 43.3 49.6 40.5 49.6 37.4V31.6L26 19.7L32 16.7L52 26.8V16.8L32 7Z"
        fill={primaryFill}
      />
      {/* Top-right bright royal blue facet */}
      <path
        d="M32 7L52 16.8V25.2L32 15.4V7Z"
        fill={blueFill}
      />
      {/* Bottom-right mint teal facet */}
      <path
        d="M32 50.6L46.8 43.1C48.5 42.2 49.6 40.4 49.6 38.4V43.4C49.6 48.8 42.1 54.5 32 59V50.6Z"
        fill={mintFill}
      />
    </svg>
  );
}

export default function StudyManagerLogo({
  variant = 'full',
  size = 'md',
  decorative = false,
  className = '',
}: {
  variant?: BrandLogoVariant;
  size?: BrandLogoSize;
  decorative?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const px = MARK_SIZES[size];
  const ariaProps = decorative
    ? { 'aria-hidden': true as const }
    : { role: 'img' as const, 'aria-label': t('common.brandLogoAlt') };

  if (variant === 'app-icon') {
    return (
      <span
        className={`brand-app-icon brand-size-${size} ${className}`.trim()}
        {...ariaProps}
      >
        <ShieldGlyph size={Math.round(px * 0.72)} inverted />
      </span>
    );
  }

  if (variant === 'mark') {
    return (
      <span
        className={`brand-shield-mark brand-size-${size} ${className}`.trim()}
        {...ariaProps}
      >
        <ShieldGlyph size={px} />
      </span>
    );
  }

  return (
    <span
      className={`brand-lockup brand-size-${size} ${className}`.trim()}
      {...ariaProps}
    >
      <ShieldGlyph size={px} />
      <span className="brand-wordmark">
        <span className="brand-study">Study</span>
        <span className="brand-manager">Manager</span>
      </span>
    </span>
  );
}
