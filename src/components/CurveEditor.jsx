import { useState, useRef, useCallback, useMemo } from 'react';
import { monotoneCubic } from '../color/spline.js';

const SVG_W = 400;
const SVG_H = 48;
const PAD_X = 6;
const PAD_Y = 6;
const PLOT_W = SVG_W - PAD_X * 2;
const PLOT_H = SVG_H - PAD_Y * 2;
const SAMPLES = 80;
const POINT_R = 3.5;
const SNAP_THRESHOLD = 15; // SVG units — how close pointer must be to curve to show ghost

function toSvgX(x) { return PAD_X + x * PLOT_W; }
function toSvgY(y, yMin, yMax) { return PAD_Y + (1 - (y - yMin) / (yMax - yMin)) * PLOT_H; }
function fromSvgX(sx) { return (sx - PAD_X) / PLOT_W; }
function fromSvgY(sy, yMin, yMax) { return yMin + (1 - (sy - PAD_Y) / PLOT_H) * (yMax - yMin); }

export default function CurveEditor({ points, onChange, preset, onPresetChange, presets, yMin = 0, yMax = 1, label, rangeValue, onRangeChange }) {
  const svgRef = useRef(null);
  const [dragging, setDragging] = useState(null);
  const [localPoints, setLocalPoints] = useState(null);
  const [ghost, setGhost] = useState(null);

  const activePoints = localPoints || points;
  const curve = useMemo(() => monotoneCubic(activePoints), [activePoints]);

  const pathPoints = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const x = i / SAMPLES;
    const y = Math.max(yMin, Math.min(yMax, curve(x)));
    pathPoints.push(`${toSvgX(x).toFixed(1)},${toSvgY(y, yMin, yMax).toFixed(1)}`);
  }

  function getSvgCoords(e) {
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width * SVG_W,
      y: (e.clientY - rect.top) / rect.height * SVG_H,
    };
  }

  const handlePointerDown = useCallback((e, idx) => {
    e.stopPropagation();
    e.target.setPointerCapture(e.pointerId);
    setDragging(idx);
    setLocalPoints([...points]);
    setGhost(null);
  }, [points]);

  const handlePointerMove = useCallback((e) => {
    const { x: sx, y: sy } = getSvgCoords(e);

    if (dragging !== null && localPoints) {
      let newX = fromSvgX(sx);
      const newY = Math.max(yMin, Math.min(yMax, fromSvgY(sy, yMin, yMax)));
      const updated = [...localPoints];
      if (dragging === 0) {
        newX = 0;
      } else if (dragging === updated.length - 1) {
        newX = 1;
      } else {
        newX = Math.max(updated[dragging - 1].x + 0.01, Math.min(updated[dragging + 1].x - 0.01, newX));
      }
      updated[dragging] = { x: newX, y: newY };
      setLocalPoints(updated);
      onChange(updated);
      setGhost(null);
    } else {
      const gx = Math.max(0, Math.min(1, fromSvgX(sx)));
      const curveY = Math.max(yMin, Math.min(yMax, curve(gx)));
      const curveSvgY = toSvgY(curveY, yMin, yMax);
      const dist = Math.abs(sy - curveSvgY);
      if (dist <= SNAP_THRESHOLD) {
        setGhost({ x: gx, y: curveY });
      } else {
        setGhost(null);
      }
    }
  }, [dragging, localPoints, yMin, yMax, curve, onChange]);

  const handlePointerUp = useCallback(() => {
    if (dragging !== null && localPoints) {
      onChange(localPoints);
    }
    setDragging(null);
    setLocalPoints(null);
  }, [dragging, localPoints, onChange]);

  function handleSvgClick(e) {
    if (dragging !== null) return;
    if (!ghost) return;
    const updated = [...points];
    let insertIdx = updated.findIndex((p) => p.x > ghost.x);
    if (insertIdx === -1) insertIdx = updated.length;
    updated.splice(insertIdx, 0, { x: ghost.x, y: ghost.y });
    onChange(updated);
    setGhost(null);
  }

  function removePoint(e, idx) {
    e.stopPropagation();
    if (points.length <= 2) return;
    if (idx === 0 || idx === points.length - 1) return;
    onChange(points.filter((_, i) => i !== idx));
  }

  function handleDoubleClickPoint(e, idx) {
    e.stopPropagation();
    removePoint(e, idx);
  }

  function handlePointKeyDown(e, idx) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const yStep = (yMax - yMin) * (e.shiftKey ? 1 / 20 : 1 / 100);
    const isEndpoint = idx === 0 || idx === points.length - 1;

    let handled = true;
    const updated = [...points];
    const p = { ...updated[idx] };

    switch (e.key) {
      case 'ArrowLeft': {
        if (!isEndpoint) {
          const minX = updated[idx - 1].x + 0.01;
          p.x = Math.max(minX, p.x - step);
        }
        break;
      }
      case 'ArrowRight': {
        if (!isEndpoint) {
          const maxX = updated[idx + 1].x - 0.01;
          p.x = Math.min(maxX, p.x + step);
        }
        break;
      }
      case 'ArrowUp': {
        p.y = Math.min(yMax, p.y + yStep);
        break;
      }
      case 'ArrowDown': {
        p.y = Math.max(yMin, p.y - yStep);
        break;
      }
      case 'Delete':
      case 'Backspace': {
        if (!isEndpoint && points.length > 2) {
          onChange(points.filter((_, i) => i !== idx));
          return;
        }
        break;
      }
      default:
        handled = false;
    }

    if (handled) {
      e.preventDefault();
      updated[idx] = p;
      onChange(updated);
    }
  }

  const gridYs = [];
  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i++) {
    gridYs.push(yMin + (i / gridSteps) * (yMax - yMin));
  }

  const canDelete = points.length > 2;

  return (
    <div className="curve-editor">
      <div className="curve-toolbar">
        {presets && (
          <div className="curve-presets">
            <span className="curve-label">{label}</span>
            {Object.keys(presets).map((key) => (
              <button
                key={key}
                className={`curve-preset-btn${preset === key ? ' active' : ''}`}
                onClick={() => {
                  if (onPresetChange) {
                    onPresetChange(key);
                  } else {
                    onChange(presets[key].map((p) => ({ ...p })));
                  }
                }}
              >
                {key}
              </button>
            ))}
          </div>
        )}
        {onRangeChange && (
          <label className="curve-range">
            <span>±</span>
            <input
              type="number"
              min="0"
              max="180"
              value={rangeValue}
              onChange={(e) => {
                const v = parseInt(e.target.value);
                if (!isNaN(v) && v >= 0 && v <= 180) onRangeChange(v);
              }}
              className="curve-range-input"
            />
            <span>°</span>
          </label>
        )}
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        className="curve-svg"
        role="group"
        aria-label="Curve editor"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setGhost(null)}
        onClick={handleSvgClick}
      >
        {gridYs.map((gy, i) => (
          <line
            key={i}
            x1={PAD_X} y1={toSvgY(gy, yMin, yMax)}
            x2={SVG_W - PAD_X} y2={toSvgY(gy, yMin, yMax)}
            stroke="var(--gray-200)" strokeWidth="0.5"
          />
        ))}
        {yMin < 0 && (
          <line
            x1={PAD_X} y1={toSvgY(0, yMin, yMax)}
            x2={SVG_W - PAD_X} y2={toSvgY(0, yMin, yMax)}
            stroke="var(--gray-400)" strokeWidth="0.5" strokeDasharray="3,2"
          />
        )}
        <polyline
          points={pathPoints.join(' ')}
          fill="none"
          stroke="var(--gray-900)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {ghost && dragging === null && (
          <circle
            cx={toSvgX(ghost.x)}
            cy={toSvgY(ghost.y, yMin, yMax)}
            r={POINT_R}
            className="curve-point-ghost"
          />
        )}
        {activePoints.map((p, i) => {
          const isEndpoint = i === 0 || i === activePoints.length - 1;
          const pointSvgX = toSvgX(p.x);
          const pointSvgY = toSvgY(p.y, yMin, yMax);
          const nearTop = pointSvgY < PAD_Y + 14;
          const deleteY = nearTop ? pointSvgY + 12 : pointSvgY - 10;
          const isDragging = dragging === i;
          return (
            <g key={i} className="curve-point-group">
              {!isEndpoint && canDelete && (
                <rect
                  x={pointSvgX - 8}
                  y={Math.min(pointSvgY, deleteY) - 6}
                  width={16}
                  height={Math.abs(deleteY - pointSvgY) + 16}
                  fill="transparent"
                />
              )}
              <circle
                cx={pointSvgX}
                cy={pointSvgY}
                r={POINT_R}
                fill={isDragging ? 'var(--gray-300)' : 'white'}
                stroke="var(--gray-900)"
                strokeWidth="1.5"
                className={`curve-point${!isEndpoint && canDelete ? ' deletable' : ''}`}
                tabIndex={0}
                role="slider"
                aria-label={`Point ${i + 1} of ${activePoints.length}`}
                aria-valuemin={yMin}
                aria-valuemax={yMax}
                aria-valuenow={Math.round(p.y * 100) / 100}
                onPointerDown={(e) => handlePointerDown(e, i)}
                onDoubleClick={(e) => handleDoubleClickPoint(e, i)}
                onKeyDown={(e) => handlePointKeyDown(e, i)}
              />
              {isDragging && (
                <text
                  x={pointSvgX}
                  y={nearTop ? pointSvgY + 12 : pointSvgY - 8}
                  textAnchor="middle"
                  dominantBaseline={nearTop ? 'hanging' : 'auto'}
                  className="curve-point-value"
                >
                  {p.y.toFixed(2)}
                </text>
              )}
              {!isDragging && !isEndpoint && canDelete && (
                <text
                  x={pointSvgX}
                  y={deleteY}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="curve-point-delete"
                  onClick={(e) => removePoint(e, i)}
                >
                  ×
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
