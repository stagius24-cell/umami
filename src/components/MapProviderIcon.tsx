interface MapProviderIconProps {
  provider: string;
  className?: string;
}

export function MapProviderIcon({ provider, className = 'h-5 w-5' }: MapProviderIconProps) {
  if (provider === 'google_maps') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          fill="#1A73E8"
          d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"
        />
        <path fill="#34A853" d="M12 2a7 7 0 0 0-4.95 2.05L12 9V2z" opacity="0.9" />
        <path fill="#FBBC04" d="M5.13 10.2C5.86 14.3 12 22 12 22V9H5a7 7 0 0 0 .13 1.2z" opacity="0.9" />
        <path fill="#EA4335" d="M12 2v7l4.95-4.95A6.97 6.97 0 0 0 12 2z" />
        <circle cx="12" cy="9" r="3" fill="#fff" />
      </svg>
    );
  }

  if (provider === 'naver_map') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <rect width="24" height="24" rx="6" fill="#03C75A" />
        <path fill="#fff" d="M14.35 12.62 9.44 5.5H6v13h3.65v-7.12l4.91 7.12H18v-13h-3.65z" />
      </svg>
    );
  }

  if (provider === 'kakao_map') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <rect width="24" height="24" rx="6" fill="#FEE500" />
        <path
          fill="#0077FF"
          d="M12 4.5a5.5 5.5 0 0 0-5.5 5.5c0 4.02 5.5 9.5 5.5 9.5s5.5-5.48 5.5-9.5A5.5 5.5 0 0 0 12 4.5z"
        />
        <circle cx="12" cy="10" r="2.2" fill="#FEE500" />
      </svg>
    );
  }

  return null;
}
