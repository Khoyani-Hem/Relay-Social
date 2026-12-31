interface RelayLogoProps {
  className?: string;
}

/**
 * Clean inline SVG logo mark for Relay:
 * Two overlapping rounded chat bubbles forming a subtle forward arrow / signal path.
 */
export function RelayLogo({ className = 'h-9 w-9' }: RelayLogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Back chat bubble */}
      <rect
        x="6"
        y="12"
        width="36"
        height="26"
        rx="11"
        fill="#6366F1"
        fillOpacity="0.32"
        stroke="#818CF8"
        strokeWidth="2"
      />
      <path
        d="M15 37.5L10 45L21 38"
        fill="#6366F1"
        fillOpacity="0.32"
        stroke="#818CF8"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Front overlapping chat bubble */}
      <rect
        x="22"
        y="22"
        width="36"
        height="26"
        rx="11"
        fill="#6366F1"
      />
      <path
        d="M49 47L54 54L43 47.5"
        fill="#6366F1"
      />
      {/* Subtle forward arrow / signal chevron path inside the overlap */}
      <path
        d="M34 30L40.5 35L34 40"
        stroke="#F4F6FA"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M42.5 32L46.5 35L42.5 38"
        stroke="#C7D2FE"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
