import { useMemo } from 'react';
import { Tooltip } from '@base-ui/react/tooltip';
import { converter, parse } from 'culori';

const toOkhsl = converter('okhsl');

function contrastOnColor(luminance) {
  return luminance > 0.18 ? '#000' : '#fff';
}

export default function Swatch({ scale, hex, luminance, pinned, pinId, customStep, hasOverride, overrideOkhsl, onRemove, onSelect, selected, weight, removeLabel = 'Remove' }) {
  const isCustom = pinned || customStep;

  const okhsl = useMemo(() => {
    if (overrideOkhsl) return overrideOkhsl;
    const c = toOkhsl(parse(hex));
    if (!c) return null;
    return { h: c.h ?? 0, s: c.s, l: c.l };
  }, [hex, overrideOkhsl]);

  function handleClick() {
    if (onSelect) {
      onSelect({ scale, hex, okhsl, luminance, pinned: !!pinned, pinId, customStep: !!customStep, hasOverride: !!hasOverride });
    }
  }

  const fg = contrastOnColor(luminance);
  let className = 'swatch';
  if (isCustom) className += ' swatch--pinned';
  if (selected) className += ' swatch--selected';

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        className={className}
        style={{ backgroundColor: hex, color: fg, flex: weight ?? 1 }}
        onClick={handleClick}
      >
        <span className="swatch-scale">{isCustom ? `\u25C6 ${scale}` : scale}</span>
        <span className="swatch-hex">{hex}</span>
        {onRemove && (
          <span
            role="button"
            tabIndex={0}
            className="swatch-remove-pin"
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onRemove(); } }}
            aria-label={removeLabel}
          >
            {removeLabel.includes('Hide') ? '\u2298' : '\u00D7'}
          </span>
        )}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup className="tooltip">
            {okhsl ? (
              <span className="tooltip-okhsl">
                <span>{hex}</span>
                <span>H {okhsl.h.toFixed(1)}&deg; S {(okhsl.s * 100).toFixed(1)}% L {(okhsl.l * 100).toFixed(1)}%</span>
              </span>
            ) : hex}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
