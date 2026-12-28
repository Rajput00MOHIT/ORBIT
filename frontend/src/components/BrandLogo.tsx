export function BrandLogo({
  collapsed = false,
}: {
  collapsed?: boolean;
  dark?: boolean;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <svg
        width={collapsed ? 28 : 32}
        height={collapsed ? 28 : 32}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <defs>
          <linearGradient id="gradioOrbitMark" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF9A3C" />
            <stop offset="100%" stopColor="#FF7C00" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="14" fill="#171717" />
        <ellipse
          cx="32"
          cy="32"
          rx="22"
          ry="11"
          transform="rotate(-26 32 32)"
          stroke="#FFFFFF"
          strokeOpacity="0.35"
          strokeWidth="2.5"
        />
        <path d="M32 16L45 23.5V38.5L32 46L19 38.5V23.5L32 16Z" fill="url(#gradioOrbitMark)" />
        <path
          d="M32 16V31M32 31L45 23.5M32 31L19 23.5"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="50" cy="20" r="4" fill="#FF7C00" />
      </svg>

      {!collapsed ? (
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05 }}>
          <span
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: '#171717',
            }}
          >
            ORBIT
          </span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: '#FF7C00',
              marginTop: 2,
            }}
          >
            OPERATIONS
          </span>
        </div>
      ) : null}
    </div>
  );
}
