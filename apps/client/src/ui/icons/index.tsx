import type { SVGProps } from 'react';

/**
 * Iconografía original de IMPERIUM (SVG). Estilo: volumen con degradados,
 * contorno oscuro y brillos, coherente con la estética medieval.
 */

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 28): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 32 32',
  'aria-hidden': true,
  focusable: false,
});

/** Definiciones de degradados compartidas (se montan una vez en la app). */
export function IconDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        <linearGradient id="ig-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbe7a4" />
          <stop offset=".5" stopColor="#e0b04a" />
          <stop offset="1" stopColor="#8f6420" />
        </linearGradient>
        <linearGradient id="ig-wood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c98b4e" />
          <stop offset="1" stopColor="#6e4220" />
        </linearGradient>
        <linearGradient id="ig-stone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e4e1da" />
          <stop offset="1" stopColor="#8b8780" />
        </linearGradient>
        <linearGradient id="ig-iron" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c9d3e0" />
          <stop offset=".5" stopColor="#6e7a8c" />
          <stop offset="1" stopColor="#3b4352" />
        </linearGradient>
        <linearGradient id="ig-wheat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe39a" />
          <stop offset="1" stopColor="#c48a26" />
        </linearGradient>
        <linearGradient id="ig-gem" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2c6ff" />
          <stop offset=".45" stopColor="#a54de0" />
          <stop offset="1" stopColor="#4a1680" />
        </linearGradient>
        <linearGradient id="ig-red" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e05a4a" />
          <stop offset="1" stopColor="#7a1a18" />
        </linearGradient>
        <linearGradient id="ig-blue" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fa6e0" />
          <stop offset="1" stopColor="#2a4680" />
        </linearGradient>
        <linearGradient id="ig-steel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f0f2f5" />
          <stop offset=".5" stopColor="#aab2bd" />
          <stop offset="1" stopColor="#5f6773" />
        </linearGradient>
        <linearGradient id="ig-parch" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f5e6c0" />
          <stop offset="1" stopColor="#c9a86a" />
        </linearGradient>
        <linearGradient id="ig-horse" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b07a4a" />
          <stop offset="1" stopColor="#5a3418" />
        </linearGradient>
      </defs>
    </svg>
  );
}

const ink = '#24190f';

export const WoodIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2">
      <rect x="3" y="15" width="24" height="7" rx="3.5" fill="url(#ig-wood)" transform="rotate(-12 15 18)" />
      <rect x="5" y="8" width="24" height="7" rx="3.5" fill="url(#ig-wood)" transform="rotate(-12 17 11)" />
      <ellipse cx="5" cy="21.5" rx="3.2" ry="3.5" fill="#e2b77c" />
      <ellipse cx="7" cy="14.5" rx="3.2" ry="3.5" fill="#e2b77c" />
    </g>
    <circle cx="5" cy="21.5" r="1.2" fill="none" stroke="#8a5a2e" />
    <circle cx="7" cy="14.5" r="1.2" fill="none" stroke="#8a5a2e" />
  </svg>
);

export const StoneIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M3 22l4-9 9-2 5 6-2 8H6z" fill="url(#ig-stone)" />
      <path d="M15 12l8-4 6 5-1 9-7 3 2-8z" fill="#a8a49c" />
    </g>
    <path d="M7 14l7-1.5" stroke="#fff" strokeOpacity=".6" />
  </svg>
);

export const FoodIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1">
      {[-18, 0, 18].map((a) => (
        <g key={a} transform={`rotate(${a} 16 28)`}>
          <path d="M16 28V9" stroke="#9a6a1e" strokeWidth="1.6" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <ellipse cx="14" cy={7 + i * 4} rx="2" ry="3" fill="url(#ig-wheat)" transform={`rotate(-25 14 ${7 + i * 4})`} />
              <ellipse cx="18" cy={7 + i * 4} rx="2" ry="3" fill="url(#ig-wheat)" transform={`rotate(25 18 ${7 + i * 4})`} />
            </g>
          ))}
        </g>
      ))}
    </g>
  </svg>
);

export const IronIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M4 20l5-7h17l-4 7z" fill="url(#ig-iron)" />
      <path d="M4 20h18v4H4z" fill="#4b5462" />
      <path d="M22 20l4-7v4l-4 7z" fill="#2f3541" />
    </g>
    <path d="M10 14.5h13" stroke="#fff" strokeOpacity=".55" />
  </svg>
);

export const GoldIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.1">
      <ellipse cx="12" cy="22" rx="8" ry="3.5" fill="#b58325" />
      <rect x="4" y="18" width="16" height="4" fill="url(#ig-gold)" />
      <ellipse cx="12" cy="18" rx="8" ry="3.5" fill="url(#ig-gold)" />
      <ellipse cx="20" cy="15" rx="8" ry="3.5" fill="#b58325" />
      <rect x="12" y="11" width="16" height="4" fill="url(#ig-gold)" />
      <ellipse cx="20" cy="11" rx="8" ry="3.5" fill="url(#ig-gold)" />
    </g>
    <ellipse cx="20" cy="11" rx="4" ry="1.5" fill="none" stroke="#fff6cf" strokeOpacity=".8" />
  </svg>
);

export const HorseIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path
      d="M9 28l1-8c-3-2-4-5-3-9l5-6 2 2 4-1c4 1 7 4 7 8l-3 2-3-2-2 2 4 4v8h-3l-1-6-4-2-2 8z"
      fill="url(#ig-horse)"
      stroke={ink}
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <path d="M12 6c-2 3-3 5-2 8" stroke="#2a1608" strokeWidth="2" fill="none" />
    <circle cx="18" cy="10" r="1" fill={ink} />
  </svg>
);

export const GemIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke="#2a0b45" strokeWidth="1.1" strokeLinejoin="round">
      <path d="M8 6h16l5 7-13 15L3 13z" fill="url(#ig-gem)" />
      <path d="M3 13h26M8 6l4 7 4-7 4 7 4-7M12 13l4 15 4-15" fill="none" stroke="#f3d8ff" strokeOpacity=".6" />
    </g>
  </svg>
);

export const PlusIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M16 7v18M7 16h18" stroke="#fff4d6" strokeWidth="4.5" strokeLinecap="round" />
  </svg>
);

export const MailIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="4" y="8" width="24" height="17" rx="2" fill="url(#ig-parch)" stroke={ink} strokeWidth="1.3" />
    <path d="M4 9l12 9 12-9" fill="none" stroke={ink} strokeWidth="1.3" />
    <circle cx="16" cy="18" r="3" fill="url(#ig-red)" stroke={ink} />
  </svg>
);

export const BellIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M16 4c-5 0-8 4-8 9v6l-3 4h22l-3-4v-6c0-5-3-9-8-9z" fill="url(#ig-gold)" stroke={ink} strokeWidth="1.3" />
    <circle cx="16" cy="26" r="3" fill="url(#ig-gold)" stroke={ink} />
  </svg>
);

export const GearIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path
      d="M14 3h4l1 4 3 1.3 3.6-2 2.8 2.8-2 3.6L27.7 14l4 1v4l-4 1-1.3 3 2 3.6-2.8 2.8-3.6-2L19 27.7 18 31h-4l-1-3.3-3-1.3-3.6 2-2.8-2.8 2-3.6L4.3 19 1 18v-4l3.3-1 1.3-3-2-3.6 2.8-2.8 3.6 2L13 4.3z"
      transform="scale(.94) translate(1 1)"
      fill="url(#ig-steel)"
      stroke={ink}
      strokeWidth="1.2"
    />
    <circle cx="16" cy="16" r="5" fill="#3b4352" stroke={ink} />
  </svg>
);

export const CastleIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M3 28V14h3v-3h3v3h2V8h3V5h4v3h3v6h2v-3h3v3h3v14z" fill="url(#ig-stone)" />
      <path d="M13 28v-6a3 3 0 016 0v6z" fill="#4a3020" />
      <path d="M14 5l2-3 2 3" fill="url(#ig-red)" />
    </g>
  </svg>
);

export const MapIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M3 7l8-3 10 3 8-3v21l-8 3-10-3-8 3z" fill="url(#ig-parch)" />
      <path d="M11 4v21M21 7v21" />
    </g>
    <path d="M6 18c3-4 6 2 9-3s6 1 9-3" stroke="#a3262a" strokeWidth="1.5" strokeDasharray="2 2" fill="none" />
    <circle cx="24" cy="12" r="1.8" fill="#a3262a" />
  </svg>
);

export const ShieldIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="url(#ig-blue)" stroke={ink} strokeWidth="1.3" />
    <path d="M16 3v26M5 13h22" stroke="url(#ig-gold)" strokeWidth="2.5" />
    <path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="none" stroke="url(#ig-gold)" strokeWidth="1.5" />
  </svg>
);

export const ScalesIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2">
      <path d="M16 4v22M10 28h12" stroke="url(#ig-gold)" strokeWidth="2.4" />
      <path d="M5 8h22" stroke="url(#ig-gold)" strokeWidth="2" />
      <path d="M2 18l4-9 4 9z" fill="url(#ig-gold)" />
      <path d="M22 18l4-9 4 9z" fill="url(#ig-gold)" />
      <circle cx="16" cy="4" r="2" fill="url(#ig-gold)" />
    </g>
  </svg>
);

export const ScrollIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2">
      <path d="M8 5h16v20a3 3 0 01-3 3H6a3 3 0 003-3V8a3 3 0 00-3-3z" fill="url(#ig-parch)" />
      <path d="M12 11h9M12 15h9M12 19h6" stroke="#7a5a2e" />
      <path d="M24 5a3 3 0 010 6h-2" fill="url(#ig-parch)" />
    </g>
  </svg>
);

export const FlaskIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.3" strokeLinejoin="round">
      <path d="M12 3h8M13 3v8L5 25a2 2 0 002 3h18a2 2 0 002-3l-8-14V3" fill="#dfe8f0" fillOpacity=".55" />
      <path d="M8.5 20h15l2.5 5H6z" fill="#5fb3a0" />
    </g>
    <circle cx="13" cy="23" r="1.2" fill="#e8fff8" />
    <circle cx="18" cy="21.5" r="0.9" fill="#e8fff8" />
  </svg>
);

export const SwordIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M26 3l3 3-15 15-3-3z" fill="url(#ig-steel)" />
      <path d="M8 16l8 8-2 2-8-8z" fill="url(#ig-gold)" />
      <path d="M10 22l-5 5-2-2 5-5z" fill="#5a3a20" />
      <circle cx="3.5" cy="28.5" r="2" fill="url(#ig-gold)" />
    </g>
  </svg>
);

export const ChestIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M4 14h24v13H4z" fill="url(#ig-wood)" />
      <path d="M4 14c0-6 4-8 12-8s12 2 12 8z" fill="#9a6a3a" />
      <path d="M4 14h24M9 7v20M23 7v20" stroke="url(#ig-gold)" strokeWidth="2" />
      <rect x="13.5" y="12" width="5" height="6" rx="1" fill="url(#ig-gold)" />
    </g>
  </svg>
);

export const HammerIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.3" strokeLinejoin="round">
      <path d="M14 13l3 3-11 11-3-3z" fill="url(#ig-wood)" />
      <path d="M12 7l6-4 9 9-4 6z" fill="url(#ig-steel)" />
    </g>
  </svg>
);

export const ArrowUpIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M16 3l11 12h-6v13H11V15H5z" fill="url(#ig-gold)" stroke={ink} strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);

export const BookIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M16 8c-4-3-9-3-13-2v19c4-1 9-1 13 2 4-3 9-3 13-2V6c-4-1-9-1-13 2z" fill="url(#ig-parch)" />
      <path d="M16 8v19" />
      <path d="M6 11h7M6 15h7M19 11h7M19 15h7" stroke="#8a6a3a" />
    </g>
  </svg>
);

export const HelmetIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.3" strokeLinejoin="round">
      <path d="M6 26V15C6 8 10 4 16 4s10 4 10 11v11h-6v-7h-8v7z" fill="url(#ig-steel)" />
      <path d="M8 15h16" stroke="#2f3541" strokeWidth="2.5" />
      <path d="M16 4c1-2 4-3 6-2-2 1-3 2-3 4" fill="url(#ig-red)" />
    </g>
  </svg>
);

export const BannerIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M6 4h20" stroke="url(#ig-gold)" strokeWidth="2.5" />
      <path d="M8 5h16v20l-8-4-8 4z" fill="url(#ig-red)" />
      <path d="M16 9l2 4h4l-3 3 1 4-4-2-4 2 1-4-3-3h4z" fill="url(#ig-gold)" />
    </g>
  </svg>
);

export const TrophyIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <g stroke={ink} strokeWidth="1.2" strokeLinejoin="round">
      <path d="M9 4h14v7a7 7 0 01-14 0z" fill="url(#ig-gold)" />
      <path d="M9 7H4c0 5 3 7 6 7M23 7h5c0 5-3 7-6 7" fill="none" stroke="url(#ig-gold)" strokeWidth="2" />
      <path d="M14 18h4v5h-4zM10 23h12v4H10z" fill="url(#ig-gold)" />
    </g>
  </svg>
);

export const PowerIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M16 2c2 5 8 7 8 15a8 8 0 01-16 0c0-4 2-6 3-8 0 3 1 5 3 5-1-5 0-9 2-12z" fill="url(#ig-red)" stroke={ink} strokeWidth="1.2" />
    <path d="M16 14c2 3 4 4 4 7a4 4 0 01-8 0c0-2 1-3 2-4 0 1 1 2 2 2z" fill="url(#ig-gold)" />
  </svg>
);

export const ChatIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 6h24v15H14l-6 5v-5H4z" fill="url(#ig-parch)" stroke={ink} strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);

export const SendIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M3 15L29 4 22 28l-6-9z" fill="url(#ig-gold)" stroke={ink} strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M16 19l13-15" stroke={ink} strokeWidth="1.2" />
  </svg>
);

export const ZoomInIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M16 8v16M8 16h16" stroke="#f3e6c4" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);
export const ZoomOutIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 16h16" stroke="#f3e6c4" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);
export const ExpandIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M5 12V5h7M20 5h7v7M27 20v7h-7M12 27H5v-7" stroke="#f3e6c4" strokeWidth="3" fill="none" strokeLinecap="round" />
  </svg>
);
export const CloseIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 8l16 16M24 8L8 24" stroke="#f3e6c4" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);
export const ClockIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="16" cy="16" r="12" fill="url(#ig-parch)" stroke={ink} strokeWidth="1.4" />
    <path d="M16 9v7l5 3" stroke={ink} strokeWidth="2" fill="none" strokeLinecap="round" />
  </svg>
);
export const CrownIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 24L2 9l8 6 6-10 6 10 8-6-2 15z" fill="url(#ig-gold)" stroke={ink} strokeWidth="1.3" strokeLinejoin="round" />
    <rect x="4" y="24" width="24" height="4" fill="url(#ig-gold)" stroke={ink} strokeWidth="1.2" />
    <circle cx="16" cy="18" r="2" fill="url(#ig-red)" />
  </svg>
);

/** Retrato heráldico del señor (yelmo coronado). */
export function LordAvatar({ size = 84 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 84 84" aria-hidden>
      <defs>
        <radialGradient id="av-bg" cx=".5" cy=".35" r=".7">
          <stop offset="0" stopColor="#7a2a24" />
          <stop offset="1" stopColor="#2a0d0b" />
        </radialGradient>
      </defs>
      <rect width="84" height="84" fill="url(#av-bg)" />
      <path d="M0 84c4-14 18-20 42-20s38 6 42 20z" fill="#3a2418" />
      <path d="M8 84c3-10 14-15 34-15s31 5 34 15z" fill="url(#ig-red)" />
      <path d="M30 70h24l-4 14H34z" fill="url(#ig-gold)" opacity=".9" />
      <path d="M22 60V38c0-13 9-20 20-20s20 7 20 20v22c-5 5-12 7-20 7s-15-2-20-7z" fill="url(#ig-steel)" stroke="#1b1f26" strokeWidth="1.5" />
      <path d="M22 42h40" stroke="#1b1f26" strokeWidth="5" />
      <path d="M42 18v44" stroke="#5f6773" strokeWidth="2" />
      <g fill="#1b1f26">
        {[30, 34, 38, 46, 50, 54].map((x) => (
          <rect key={x} x={x} y="49" width="2" height="7" rx="1" />
        ))}
      </g>
      <path d="M24 20l-2-12 9 6 11-10 11 10 9-6-2 12z" fill="url(#ig-gold)" stroke="#5a3a10" strokeWidth="1.3" />
      <circle cx="42" cy="12" r="2.5" fill="url(#ig-red)" />
      <circle cx="31" cy="15" r="1.8" fill="#4fa0e0" />
      <circle cx="53" cy="15" r="1.8" fill="#4fa0e0" />
    </svg>
  );
}

/** Insignia del reino: escudo con torre en el color del reino. */
export function KingdomCrest({ color = '#8f1d1d', size = 56 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size * 1.25} viewBox="0 0 56 70" aria-hidden>
      <path d="M4 2h48v30c0 18-12 28-24 34C16 60 4 50 4 32z" fill={color} stroke="url(#ig-gold)" strokeWidth="3" />
      <path d="M4 2h48v30c0 18-12 28-24 34C16 60 4 50 4 32z" fill="url(#ig-red)" opacity=".25" />
      <path d="M18 46V28h4v-5h4v5h4v-5h4v5h4v18z" fill="url(#ig-gold)" stroke="#5a3a10" strokeWidth="1" />
      <path d="M25 46v-6a3 3 0 016 0v6z" fill="#3a1410" />
      <path d="M10 8h36" stroke="url(#ig-gold)" strokeWidth="1.2" opacity=".7" />
    </svg>
  );
}

export const RESOURCE_ICONS = {
  wood: WoodIcon,
  stone: StoneIcon,
  food: FoodIcon,
  iron: IronIcon,
  gold: GoldIcon,
  horses: HorseIcon,
  gems: GemIcon,
} as const;
