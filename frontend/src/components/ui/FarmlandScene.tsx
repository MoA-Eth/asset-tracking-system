/**
 * A drawn landscape for the start page: sky, a distant plateau, a tree line and rows of crops.
 * Purely decorative; swap it for a photograph of Ethiopian farmland when the Ministry supplies one.
 */
export function FarmlandScene({ className = '' }: { className?: string }) {
  const rows = Array.from({ length: 14 }, (_, i) => i);
  const trees = [
    [70, 214, 16],
    [120, 206, 22],
    [175, 216, 14],
    [240, 204, 24],
    [300, 212, 17],
    [355, 200, 26],
    [420, 210, 18],
    [470, 204, 22],
    [530, 214, 15],
    [580, 206, 20],
  ] as const;
  return (
    <svg
      aria-hidden
      viewBox="0 0 640 400"
      preserveAspectRatio="xMidYMid slice"
      className={className}
    >
      <defs>
        <linearGradient id="fs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5aa7e6" />
          <stop offset="1" stopColor="#d9eefb" />
        </linearGradient>
        <linearGradient id="fs-field" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7cc243" />
          <stop offset="1" stopColor="#3f9a2a" />
        </linearGradient>
      </defs>
      <rect width="640" height="400" fill="url(#fs-sky)" />
      {/* Clouds */}
      <g fill="#fff" opacity="0.85">
        <ellipse cx="150" cy="60" rx="46" ry="12" />
        <ellipse cx="180" cy="52" rx="28" ry="12" />
        <ellipse cx="470" cy="42" rx="54" ry="13" />
        <ellipse cx="505" cy="34" rx="30" ry="12" />
      </g>
      {/* Plateau and far hills */}
      <path d="M0 200 L120 186 L210 150 L420 146 L470 168 L640 172 V230 H0Z" fill="#8c9b8f" />
      <path d="M210 150 L420 146 L428 156 L204 160Z" fill="#a7b0a3" />
      <path d="M0 214 Q160 188 320 206 T640 196 V240 H0Z" fill="#6f9d5c" />
      {/* Tree line */}
      <g fill="#2f6b2a">
        {trees.map(([x, y, r]) => (
          <g key={x}>
            <rect x={x - 2} y={y} width="4" height="16" fill="#4a3b2a" />
            <circle cx={x} cy={y - r / 3} r={r} />
          </g>
        ))}
      </g>
      {/* Fields with crop rows running towards the viewer */}
      <path d="M0 226 Q320 212 640 224 V400 H0Z" fill="url(#fs-field)" />
      <g stroke="#2e7d1f" strokeWidth="3" fill="none" opacity="0.55">
        {rows.map((i) => {
          const y = 236 + i * i * 0.9 + i * 6;
          return <path key={i} d={`M-20 ${y + 20} Q320 ${y - 8} 660 ${y + 6}`} />;
        })}
      </g>
      <g stroke="#a6dc6a" strokeWidth="2" fill="none" opacity="0.5">
        {rows.map((i) => {
          const y = 240 + i * i * 0.9 + i * 6;
          return <path key={i} d={`M-20 ${y + 20} Q320 ${y - 8} 660 ${y + 6}`} />;
        })}
      </g>
    </svg>
  );
}
