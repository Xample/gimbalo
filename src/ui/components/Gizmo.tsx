import type { ViewState } from '../../core/keyframes/keyframes';
import { useT } from '../i18n/i18n';

interface GizmoProps {
  view: ViewState;
  onReset: () => void;
}

/**
 * Discreet attitude indicator: the ring shows where the camera looks (wedge = field of view),
 * the inner horizon shows pitch and roll. Double-click to face forward again.
 */
export function Gizmo({ view, onReset }: GizmoProps) {
  const t = useT();
  const size = 72, c = size / 2, ring = 31, inner = 21;
  const halfFov = Math.min(view.fov, 300) / 2;
  // yaw > 0 turns left: draw it counter-clockwise from the top
  const angle = (deg: number) => ((-view.yaw - deg - 90) * Math.PI) / 180;
  const arc = (from: number, to: number, r: number) => {
    const a0 = angle(from), a1 = angle(to);
    const large = Math.abs(to - from) > 180 ? 1 : 0;
    return `M ${c + r * Math.cos(a0)} ${c + r * Math.sin(a0)} A ${r} ${r} 0 ${large} 0 ${c + r * Math.cos(a1)} ${c + r * Math.sin(a1)}`;
  };
  const horizonOffset = (view.pitch / 90) * inner;
  return (
    <div className="gizmo" title={t('gizmo.title')} onDoubleClick={onReset}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <clipPath id="gizmo-clip"><circle cx={c} cy={c} r={inner} /></clipPath>
        </defs>
        <circle cx={c} cy={c} r={ring} className="g-ring" />
        {[0, 90, 180, 270].map((d) => {
          const a = ((d - 90) * Math.PI) / 180;
          return <line key={d} className="g-tick" x1={c + (ring - 3) * Math.cos(a)} y1={c + (ring - 3) * Math.sin(a)} x2={c + (ring + 3) * Math.cos(a)} y2={c + (ring + 3) * Math.sin(a)} />;
        })}
        <path d={arc(-halfFov, halfFov, ring)} className="g-fov" />
        <g clipPath="url(#gizmo-clip)">
          <circle cx={c} cy={c} r={inner} className="g-ground" />
          <g transform={`rotate(${-view.roll} ${c} ${c}) translate(0 ${horizonOffset})`}>
            <rect x={c - inner * 2} y={c - inner * 3} width={inner * 4} height={inner * 3} className="g-sky" />
            <line x1={c - inner * 2} y1={c} x2={c + inner * 2} y2={c} className="g-horizon" />
          </g>
        </g>
        <circle cx={c} cy={c} r={inner} className="g-inner" />
        <path d={`M ${c - 7} ${c} h 4 M ${c + 3} ${c} h 4 M ${c} ${c - 1.5} v 3`} className="g-reticle" />
      </svg>
      <div className="g-values">
        <span>{Math.round(view.yaw)}°</span><span>{Math.round(view.pitch)}°</span><span>{Math.round(view.roll)}°</span>
      </div>
    </div>
  );
}
