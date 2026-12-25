import React from 'react';
import type { RingDay } from './compliance';

const Eyes: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <>
    <ellipse cx={x} cy={y} rx="4" ry="5.5" fill="#1B1D22" />
    <ellipse cx={100 - x} cy={y} rx="4" ry="5.5" fill="#1B1D22" />
  </>
);
const Nose: React.FC<{ y: number }> = ({ y }) => <ellipse cx="50" cy={y} rx="5" ry="3.8" fill="#1B1D22" />;

/** The id is what the database keeps as a person's picture. */
const FACES: Record<string, { label: string; ground: string; face: React.ReactNode }> = {
  fox: {
    label: 'تعلب',
    ground: '#FFE3CC',
    face: (
      <>
        <path d="M20 20L42 36L22 50z M80 20L58 36L78 50z" fill="#E96F22" />
        <path d="M18 46Q50 20 82 46Q80 70 50 86Q20 70 18 46z" fill="#F58A3C" />
        <path d="M18 46Q38 50 50 86Q20 70 18 46z M82 46Q62 50 50 86Q80 70 82 46z" fill="#FFF6EC" />
        <Eyes x={38} y={54} />
        <Nose y={78} />
      </>
    )
  },
  panda: {
    label: 'باندا',
    ground: '#D5F0E0',
    face: (
      <>
        <circle cx="26" cy="30" r="12" fill="#23262B" />
        <circle cx="74" cy="30" r="12" fill="#23262B" />
        <ellipse cx="50" cy="55" rx="34" ry="31" fill="#fff" />
        <ellipse cx="36" cy="54" rx="9" ry="11" fill="#23262B" transform="rotate(20 36 54)" />
        <ellipse cx="64" cy="54" rx="9" ry="11" fill="#23262B" transform="rotate(-20 64 54)" />
        <circle cx="37" cy="53" r="3.4" fill="#fff" />
        <circle cx="63" cy="53" r="3.4" fill="#fff" />
        <Nose y={68} />
      </>
    )
  },
  lion: {
    label: 'أسد',
    ground: '#FFEDBD',
    face: (
      <>
        <circle cx="50" cy="52" r="39" fill="#B9651B" />
        <circle cx="29" cy="30" r="9" fill="#F2B248" />
        <circle cx="71" cy="30" r="9" fill="#F2B248" />
        <circle cx="50" cy="54" r="28" fill="#F8C560" />
        <ellipse cx="50" cy="67" rx="13" ry="10" fill="#FFF1D2" />
        <Eyes x={40} y={51} />
        <Nose y={63} />
      </>
    )
  },
  wolf: {
    label: 'ديب',
    ground: '#D7E0F4',
    face: (
      <>
        <path d="M22 16L44 36L22 50z M78 16L56 36L78 50z" fill="#4F5D7D" />
        <path d="M17 48Q50 22 83 48Q78 72 50 86Q22 72 17 48z" fill="#7484A6" />
        <path d="M30 60Q50 44 70 60Q66 78 50 86Q34 78 30 60z" fill="#F2F5FC" />
        <Eyes x={37} y={53} />
        <Nose y={74} />
      </>
    )
  },
  cat: {
    label: 'قطة',
    ground: '#EBDCFB',
    face: (
      <>
        <path d="M22 18L44 32L22 50z M78 18L56 32L78 50z" fill="#8A5FC4" />
        <ellipse cx="50" cy="55" rx="34" ry="30" fill="#A97FDD" />
        <path d="M12 58L30 61 M12 69L30 66 M88 58L70 61 M88 69L70 66" stroke="#5B3A8C" strokeWidth="2.5" strokeLinecap="round" />
        <Eyes x={38} y={52} />
        <Nose y={64} />
      </>
    )
  },
  owl: {
    label: 'بومة',
    ground: '#EFE4D2',
    face: (
      <>
        <path d="M20 20Q50 34 80 20Q88 88 50 90Q12 88 20 20z" fill="#86603E" />
        <circle cx="36" cy="50" r="15" fill="#FFF7E8" />
        <circle cx="64" cy="50" r="15" fill="#FFF7E8" />
        <path d="M44 62L56 62L50 74z" fill="#F2A02E" />
        <Eyes x={38} y={50} />
      </>
    )
  },
  bear: {
    label: 'دب',
    ground: '#F8DCCB',
    face: (
      <>
        <circle cx="26" cy="29" r="12" fill="#7A4B32" />
        <circle cx="74" cy="29" r="12" fill="#7A4B32" />
        <circle cx="26" cy="29" r="6" fill="#D49A78" />
        <circle cx="74" cy="29" r="6" fill="#D49A78" />
        <ellipse cx="50" cy="55" rx="34" ry="31" fill="#94603F" />
        <ellipse cx="50" cy="68" rx="15" ry="12" fill="#F0CDB0" />
        <Eyes x={37} y={50} />
        <Nose y={63} />
      </>
    )
  },
  rabbit: {
    label: 'أرنب',
    ground: '#FAD9E6',
    face: (
      <>
        <ellipse cx="35" cy="25" rx="9" ry="24" fill="#fff" />
        <ellipse cx="65" cy="25" rx="9" ry="24" fill="#fff" />
        <ellipse cx="35" cy="26" rx="4" ry="17" fill="#F2A3C0" />
        <ellipse cx="65" cy="26" rx="4" ry="17" fill="#F2A3C0" />
        <ellipse cx="50" cy="62" rx="31" ry="27" fill="#fff" />
        <circle cx="29" cy="70" r="5" fill="#F9C6D8" />
        <circle cx="71" cy="70" r="5" fill="#F9C6D8" />
        <Eyes x={39} y={59} />
        <Nose y={70} />
      </>
    )
  }
};
export const AVATARS = Object.keys(FACES);
export const avatarLabel = (id: string): string => FACES[id]?.label ?? id;

/** A random start, so people who skip this choice do not all look the same. */
export const randomAvatar = (): string => AVATARS[Math.floor(Math.random() * AVATARS.length)];

const RADIUS = 46;
const pointAt = (degrees: number): string => {
  const t = ((degrees - 90) * Math.PI) / 180;
  return `${(50 + RADIUS * Math.cos(t)).toFixed(2)} ${(50 + RADIUS * Math.sin(t)).toFixed(2)}`;
};
const RING_LOOK: Record<RingDay, { stroke: string; width: number }> = {
  f: { stroke: 'var(--line)', width: 6.5 },
  m: { stroke: 'var(--miss)', width: 2.5 },
  r: { stroke: 'var(--text)', width: 2.5 },
  d: { stroke: 'var(--accent)', width: 6.5 }
};

/** A person's picture inside a ring with one dash for each day. */
export const Runner: React.FC<{ avatar: string; size: number; ring?: RingDay[] }> = ({ avatar, size, ring }) => {
  const known = FACES[avatar];
  const slot = 360 / (ring?.length || 1);
  const gap = Math.min(slot * 0.3, 7);
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      {ring && ring.length > 0 && (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full" fill="none">
          {(Object.keys(RING_LOOK) as RingDay[]).map(kind => (
            <path
              key={kind}
              stroke={RING_LOOK[kind].stroke}
              strokeWidth={RING_LOOK[kind].width}
              d={ring
                .map((day, i) => (day === kind ? `M${pointAt(i * slot + gap / 2)}A${RADIUS} ${RADIUS} 0 0 1 ${pointAt((i + 1) * slot - gap / 2)}` : ''))
                .join('')}
            />
          ))}
        </svg>
      )}
      <span
        className="absolute rounded-full overflow-hidden grid place-items-center"
        style={{ inset: ring ? '11%' : 0, background: known?.ground ?? '#fff', fontSize: size * 0.45 }}
      >
        {known ? <svg viewBox="0 0 100 100" className="w-full h-full">{known.face}</svg> : avatar}
      </span>
    </span>
  );
};
