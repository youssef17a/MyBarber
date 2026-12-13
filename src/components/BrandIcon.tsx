interface BrandIconProps {
  className?: string;
}

export function BrandIcon({ className = 'w-7 h-7' }: BrandIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="64" height="64" rx="14" fill="#121316" />
      <circle cx="21" cy="44" r="5.5" stroke="#FFFFFF" strokeWidth="3.2" />
      <circle cx="43" cy="44" r="5.5" stroke="#FFFFFF" strokeWidth="3.2" />
      <path d="M24.8 39.8L43 16" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M39.2 39.8L21 16" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="32" cy="30.5" r="2.2" fill="#FFFFFF" />
    </svg>
  );
}
