import React from 'react';
import { Crown, Gem } from 'lucide-react';
import { CHARACTERS } from './characters';
import type { RingDay } from './compliance';
import { frameOf } from './frames';

const PICTURES = import.meta.glob<string>('./characters/*.svg', { eager: true, query: '?url', import: 'default' });
const ANIMALS = CHARACTERS.filter(c => c.group === 'ANIMALS');

/** A random start, so people who skip this choice do not all look the same. An animal suits everyone. */
export const randomAvatar = (): string => ANIMALS[Math.floor(Math.random() * ANIMALS.length)].id;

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

/** A person's character inside the frame their finished days earned, and a ring with one dash for each day. */
export const Runner: React.FC<{ avatar: string; size: number; ring?: RingDay[]; days?: number }> = ({ avatar, size, ring, days = 0 }) => {
  const { id: frame } = frameOf(days).frame;
  const picture = PICTURES[`./characters/${avatar}.svg`];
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
      {frame !== 'plain' && <span className={`arena-frame arena-frame-${frame}`} style={{ inset: ring ? '11%' : 0 }} />}
      <span
        className="absolute rounded-full overflow-hidden grid place-items-center"
        style={{ inset: `${(ring ? 11 : 0) + (frame === 'plain' ? 0 : 5.5)}%`, background: '#fff', fontSize: size * 0.45 }}
      >
        {picture ? <img src={picture} alt="" className="w-full h-full" /> : avatar}
      </span>
      {size >= 72 && (frame === 'legend' || frame === 'diamond') && (
        <span className={`arena-crest arena-frame-${frame}`} style={{ width: size * 0.26, height: size * 0.26 }}>
          {frame === 'legend' ? <Crown className="w-[62%] h-[62%]" strokeWidth={2.4} /> : <Gem className="w-[62%] h-[62%]" strokeWidth={2.4} />}
        </span>
      )}
    </span>
  );
};
