import { useState, type ReactNode } from 'react';
import { DEFAULT_STABILIZATION, type StabilizationMode, type StabilizationSettings } from '../../core/imu/orientationTrack';
import { DEFAULT_VIEW, type ViewState } from '../../core/keyframes/keyframes';
import { DEFAULT_LENS, DEFAULT_RIG, type LensCalibration, type RigCalibration } from '../../core/sphere/fisheye';
import { maxFov } from '../../core/sphere/projection';
import { useT } from '../i18n/i18n';
import { PRESETS } from '../logic/viewControls';
import { Icon, type IconName } from './Icon';
import { Segmented, Slider } from './Slider';

export type RefineState = 'none' | 'stale' | 'ready';

interface InspectorProps {
  refine: { state: RefineState; progress?: number; meanResidual?: number };
  onAnalyse: () => void;
  onCancelAnalysis: () => void;
  view: ViewState;
  onView: (patch: Partial<ViewState>) => void;
  onPreset: (preset: keyof typeof PRESETS) => void;
  stabilization: StabilizationSettings;
  hasGyro: boolean;
  onStabilization: (patch: Partial<StabilizationSettings>, group: string) => void;
  rig: RigCalibration;
  onRig: (rig: RigCalibration, group: string) => void;
  lensesOpen: boolean;
  onLensesOpen: (open: boolean) => void;
  /** Resolves with the before/after seam match, as fractions. */
  onAutoAlign: () => Promise<{ before: number; after: number }>;
  project: ReactNode;
}

const PRESET_ICONS: Record<keyof typeof PRESETS, IconName> = { normal: 'normal', wide: 'wide', planet: 'planet', tunnel: 'tunnel' };

export function Inspector(p: InspectorProps) {
  const t = useT();
  return (
    <aside className="inspector">
      <Section title={t('section.view')} icon="eye">
        <div className="presets">
          {(Object.keys(PRESETS) as Array<keyof typeof PRESETS>).map((k) => (
            <button key={k} onClick={() => p.onPreset(k)} title={t(`preset.${k}`)}><Icon name={PRESET_ICONS[k]} size={16} /><span>{t(`preset.${k}`)}</span></button>
          ))}
        </div>
        <Slider label={t('view.yaw')} value={p.view.yaw} min={-180} max={180} step={0.5} unit="°" digits={0} defaultValue={0} onChange={(v) => p.onView({ yaw: v })} />
        <Slider label={t('view.pitch')} value={p.view.pitch} min={-90} max={90} step={0.5} unit="°" digits={0} defaultValue={0} onChange={(v) => p.onView({ pitch: v })} />
        <Slider label={t('view.roll')} value={p.view.roll} min={-180} max={180} step={0.5} unit="°" digits={0} defaultValue={0} onChange={(v) => p.onView({ roll: v })} />
        <Slider label={t('view.fov')} value={p.view.fov} min={20} max={Math.floor(maxFov(p.view.distortion))} step={1} unit="°" digits={0} defaultValue={DEFAULT_VIEW.fov} onChange={(v) => p.onView({ fov: v })} />
        <Slider label={t('view.distortion')} value={p.view.distortion} min={0} max={1} step={0.01} digits={2} defaultValue={DEFAULT_VIEW.distortion} onChange={(v) => p.onView({ distortion: v })} />
      </Section>

      <Section title={t('section.level')} icon="spiritLevel">
        {p.hasGyro ? (
          <>
            <Segmented value={p.stabilization.mode} onChange={(mode: StabilizationMode) => p.onStabilization({ mode }, 'mode')} options={[
              { value: 'off', label: t('stab.off'), icon: 'levelOff', title: t('stab.offTitle') },
              { value: 'horizon', label: t('stab.horizon'), icon: 'sunset', title: t('stab.horizonTitle') },
              { value: 'full', label: t('stab.full'), icon: 'compass', title: t('stab.fullTitle') },
            ]} />
            {p.stabilization.mode === 'horizon' && (
              <Slider label={t('stab.smoothing')} value={p.stabilization.headingSmoothing} min={0} max={5} step={0.1} unit=" s" defaultValue={1}
                onChange={(v) => p.onStabilization({ headingSmoothing: v }, 'smoothing')} />
            )}
            {p.stabilization.mode !== 'off' && (
              <>
                <Slider label={t('stab.offset')} value={p.stabilization.frameOffset} min={-3} max={3} step={0.05} unit={` ${t('unit.frames')}`} digits={2} defaultValue={DEFAULT_STABILIZATION.frameOffset}
                  onChange={(v) => p.onStabilization({ frameOffset: v }, 'offset')} />
                <Slider label={t('stab.rollingShutter')} value={p.stabilization.rollingShutter} min={0} max={2} step={0.05} unit={` ${t('unit.frames')}`} digits={2} defaultValue={DEFAULT_STABILIZATION.rollingShutter}
                  onChange={(v) => p.onStabilization({ rollingShutter: v }, 'rs')} />
                <Refine {...p} />
              </>
            )}
          </>
        ) : (
          <p className="dim">{t('stab.noGyro')}</p>
        )}
      </Section>

      <Section title={t('section.lenses')} icon="lens" open={p.lensesOpen} onToggle={p.onLensesOpen}>
        <LensEditor rig={p.rig} onRig={p.onRig} onAutoAlign={p.onAutoAlign} />
      </Section>

      <Section title={t('section.project')} icon="file">{p.project}</Section>
    </aside>
  );
}

/** Image-based refinement: run the GPU analysis, then choose how smooth the result is. */
function Refine({ refine, onAnalyse, onCancelAnalysis, stabilization, onStabilization }: InspectorProps) {
  const t = useT();
  const running = refine.progress !== undefined;
  return (
    <div className="refine">
      <div className="refine-head">
        <span>{t('refine.title')}</span>
        {running
          ? <button className="danger" onClick={onCancelAnalysis}><Icon name="clear" />{t('action.cancel')}</button>
          : <button className={refine.state === 'ready' ? '' : 'primary'} onClick={onAnalyse} title={t('refine.help')}><Icon name="wand" />{refine.state === 'none' ? t('refine.analyse') : t('refine.again')}</button>}
      </div>
      {running && <div className="progress"><div className="bar"><div style={{ transform: `scaleX(${refine.progress!})` }} /></div><span>{Math.round(refine.progress! * 100)} %</span></div>}
      {!running && refine.state === 'none' && <p className="dim small">{t('refine.help')}</p>}
      {!running && refine.state === 'stale' && <p className="dim small warn-text">{t('refine.stale')}</p>}
      {!running && refine.state === 'ready' && (
        <>
          <Slider label={t('refine.smoothing')} value={stabilization.imageSmoothing} min={0} max={2} step={0.05} unit=" s" digits={2}
            defaultValue={DEFAULT_STABILIZATION.imageSmoothing} onChange={(v) => onStabilization({ imageSmoothing: v }, 'image')} />
          {refine.meanResidual !== undefined && <p className="dim small">{t('refine.result', { value: refine.meanResidual.toFixed(2) })}</p>}
        </>
      )}
    </div>
  );
}

function Section({ title, icon, children, open, onToggle }: { title: string; icon: IconName; children: ReactNode; open?: boolean; onToggle?: (open: boolean) => void }) {
  const collapsible = onToggle !== undefined;
  const heading = <><Icon name={icon} size={12} />{title}</>;
  return (
    <section className={'section' + (collapsible && !open ? ' closed' : '')}>
      {collapsible
        ? <h2><button onClick={() => onToggle!(!open)}>{heading}<span className="chevron">{open ? '▾' : '▸'}</span></button></h2>
        : <h2>{heading}</h2>}
      {(!collapsible || open) && children}
    </section>
  );
}

function LensEditor({ rig, onRig, onAutoAlign }: Pick<InspectorProps, 'rig' | 'onRig' | 'onAutoAlign'>) {
  const t = useT();
  const [lens, setLens] = useState<0 | 1>(1);
  const [status, setStatus] = useState<string>();
  const [busy, setBusy] = useState(false);
  const l = rig.lenses[lens];
  const set = (patch: Partial<LensCalibration>, group: string) => {
    const lenses = [...rig.lenses] as [LensCalibration, LensCalibration];
    lenses[lens] = { ...l, ...patch };
    onRig({ ...rig, lenses }, `lens${lens}-${group}`);
  };
  const align = async () => {
    setBusy(true);
    setStatus(t('lenses.analysing'));
    try {
      const { before, after } = await onAutoAlign();
      const pct = (m: number) => `${Math.round((1 - m) * 100)} %`;
      setStatus(t('lenses.result', { before: pct(before), after: pct(after) }));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="dim">{t('lenses.help')}</p>
      <button className="primary wide" onClick={align} disabled={busy}><Icon name="wand" />{busy ? t('lenses.aligning') : t('lenses.auto')}</button>
      {status && <p className="status">{status}</p>}
      <Segmented small value={String(lens) as '0' | '1'} onChange={(v) => setLens(Number(v) as 0 | 1)} options={[
        { value: '0', label: t('lens.a') },
        { value: '1', label: t('lens.b') },
      ]} />
      <Slider label={t('view.yaw')} value={l.yaw} min={-8} max={8} step={0.05} unit="°" digits={2} defaultValue={0} onChange={(v) => set({ yaw: v }, 'yaw')} />
      <Slider label={t('view.pitch')} value={l.pitch} min={-8} max={8} step={0.05} unit="°" digits={2} defaultValue={0} onChange={(v) => set({ pitch: v }, 'pitch')} />
      <Slider label={t('view.roll')} value={l.roll} min={-8} max={8} step={0.05} unit="°" digits={2} defaultValue={0} onChange={(v) => set({ roll: v }, 'roll')} />
      <Slider label={t('view.fov')} value={l.fov} min={180} max={210} step={0.1} unit="°" defaultValue={DEFAULT_LENS.fov} onChange={(v) => set({ fov: v }, 'fov')} />
      <Slider label={t('lens.centerX')} value={l.centerX} min={0.45} max={0.55} step={0.001} digits={3} defaultValue={0.5} onChange={(v) => set({ centerX: v }, 'cx')} />
      <Slider label={t('lens.centerY')} value={l.centerY} min={0.45} max={0.55} step={0.001} digits={3} defaultValue={0.5} onChange={(v) => set({ centerY: v }, 'cy')} />
      <Slider label={t('lens.radius')} value={l.radius} min={0.44} max={0.56} step={0.001} digits={3} defaultValue={0.5} onChange={(v) => set({ radius: v }, 'radius')} />
      <Slider label={t('lens.blend')} value={rig.blend} min={0} max={5} step={0.1} unit="°" defaultValue={DEFAULT_RIG.blend} onChange={(v) => onRig({ ...rig, blend: v }, 'blend')} />
      <button className="wide" onClick={() => onRig(DEFAULT_RIG, 'reset')}><Icon name="reset" />{t('lens.reset')}</button>
    </>
  );
}
