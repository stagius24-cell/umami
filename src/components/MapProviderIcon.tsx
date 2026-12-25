interface MapProviderIconProps {
  provider: string;
  className?: string;
}

export function MapProviderIcon({ provider, className = 'h-5 w-5' }: MapProviderIconProps) {
  if (provider === 'google_maps') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <defs>
          <clipPath id="umami-gmaps-pin">
            <path d="M12 2C7.86 2 4.5 5.36 4.5 9.5c0 4.65 5.65 10.62 6.86 11.86a.9.9 0 0 0 1.28 0c1.21-1.24 6.86-7.21 6.86-11.86C19.5 5.36 16.14 2 12 2z" />
          </clipPath>
        </defs>
        <g clipPath="url(#umami-gmaps-pin)">
          <rect x="4" y="2" width="16" height="20" fill="#4285F4" />
          <path d="M4 2h8v7.5L4 14z" fill="#EA4335" />
          <path d="M12 2h8v7.5l-8 0z" fill="#4285F4" />
          <path d="M4 14l8-4.5v13H4z" fill="#FBBC04" />
          <path d="M12 9.5l8 4.5V22h-8z" fill="#34A853" />
          <path d="M12 2L4 9.5l8 4.5 8-4.5z" fill="#EA4335" opacity="0.25" />
        </g>
        <circle cx="12" cy="9.5" r="3" fill="#fff" />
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
