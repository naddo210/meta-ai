import { useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { formatBytes } from '@/utils/format';

interface BeforeAfterSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  beforeSize?: number;
  afterSize?: number;
}

export function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  beforeLabel = 'Original',
  afterLabel = 'Optimized',
  beforeSize,
  afterSize,
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(50);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.min(100, Math.max(0, pct)));
  };

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className="checkerboard-bg relative h-72 w-full select-none overflow-hidden rounded-xl border border-border-subtle sm:h-96"
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromClientX(e.clientX);
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
      >
        <img
          src={afterUrl}
          alt={afterLabel}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
        />

        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <img
            src={beforeUrl}
            alt={beforeLabel}
            className="h-full w-full object-contain"
          />
        </div>

        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(9,9,11,0.35)]"
          style={{ left: `${position}%` }}
        >
          <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-bg-primary text-text-primary shadow-md">
            <MoveHorizontal className="h-4 w-4" />
          </div>
        </div>

        <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-zinc-950/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
          {beforeLabel}
          {beforeSize !== undefined ? ` · ${formatBytes(beforeSize)}` : ''}
        </div>
        <div className="pointer-events-none absolute right-3 top-3 rounded-md bg-blue-600/90 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
          {afterLabel}
          {afterSize !== undefined ? ` · ${formatBytes(afterSize)}` : ''}
        </div>
      </div>

      <div className="flex items-center gap-3 text-xs text-text-muted">
        <span>Drag handle or adjust split:</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(position)}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-label="Before and after comparison split"
          className="h-1.5 flex-1 cursor-pointer accent-accent"
        />
        <span className="font-mono w-10 text-right">{Math.round(position)}%</span>
      </div>
    </div>
  );
}
