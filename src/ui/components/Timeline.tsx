import { useEffect, useRef, useState } from 'react';
import type { Easing, Keyframe } from '../../core/keyframes/keyframes';
import type { Thumbnail } from '../../media/thumbnails';
import { useClock, type PlaybackClock } from '../clock';
import { useT, type Translate } from '../i18n/i18n';
import { trackDrag } from '../logic/pointer';
import { formatTime, segments, snapToFrame, timeToX, xToTime } from '../logic/timelineMath';
import { Icon, type IconName } from './Icon';
import { Segmented } from './Slider';

export const EASINGS: readonly Easing[] = ['smooth', 'ease', 'linear', 'hold'];

/** What is selected on the timeline: a keyframe, or the transition that starts at a keyframe. */
export type Selection = { kind: 'key' | 'segment'; id: string };

export const easingLabel = (t: Translate, easing: Easing) => t(`easing.${easing}`);

interface TimelineProps {
  duration: number;
  fps: number;
  clock: PlaybackClock;
  keyframes: readonly Keyframe[];
  selection?: Selection;
  thumbnails: readonly Thumbnail[];
  /** Camera rotation speed per frame (°/s), drawn as an activity strip. */
  speeds?: readonly number[];
  onSeek: (time: number) => void;
  onSelect: (selection: Selection | undefined) => void;
  onMoveKeyframe: (id: string, time: number) => void;
  onCycleEasing: (id: string) => void;
}

/** Preview track à la Alice: filmstrip, keyframes and their transitions, gyro activity, playhead. */
export function Timeline({ duration, fps, clock, keyframes, selection, thumbnails, speeds, onSeek, onSelect, onMoveKeyframe, onCycleEasing }: TimelineProps) {
  const t = useT();
  const trackRef = useRef<HTMLDivElement>(null);

  const timeAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect();
    return snapToFrame(xToTime(clientX - rect.left, duration, rect.width), fps);
  };

  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    onSeek(timeAt(e.clientX));
    trackDrag(e, { onMove: (ev) => onSeek(timeAt(ev.clientX)) });
  };

  const dragKey = (e: React.PointerEvent, key: Keyframe) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    onSelect({ kind: 'key', id: key.id });
    const startX = e.clientX;
    let moved = false;
    trackDrag(e, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - startX) < 4) return;
        moved = true;
        onMoveKeyframe(key.id, timeAt(ev.clientX));
      },
      onEnd: () => { if (!moved) onSeek(key.time); },
    });
  };

  const pct = (time: number) => `${(timeToX(time, duration, 1) * 100).toFixed(4)}%`;
  const tile = thumbnails.length > 0 ? 100 / thumbnails.length : 0;
  const width = trackRef.current?.clientWidth ?? 1000;

  return (
    <div className="track" ref={trackRef} onPointerDown={scrub}>
      <div className="film">
        {thumbnails.map((th, i) => (
          <img key={th.url} src={th.url} alt="" draggable={false} style={{ left: `${i * tile}%`, width: `${tile}%` }} />
        ))}
      </div>
      <div className="keys">
        {segments(keyframes, duration, 1).map((s) => {
          const on = selection?.kind === 'segment' && selection.id === s.from.id;
          const linked = selection?.kind === 'key' && selection.id === s.from.id;
          const name = easingLabel(t, s.from.easing);
          return (
            <button key={s.from.id} className={`seg ease-${s.from.easing}` + (on ? ' on' : '') + (linked ? ' linked' : '')}
              style={{ left: `${s.left * 100}%`, width: `${s.width * 100}%` }} title={t('timeline.segmentTitle', { name })}
              onPointerDown={(e) => { e.stopPropagation(); onSelect({ kind: 'segment', id: s.from.id }); }}
              onDoubleClick={() => onCycleEasing(s.from.id)}>
              {s.width * width > 34 && <Icon name={`easing-${s.from.easing}`} size={12} />}
              {s.width * width > 90 && <span>{name}</span>}
            </button>
          );
        })}
        {keyframes.map((k) => (
          <button key={k.id} className={'diamond' + (selection?.kind === 'key' && k.id === selection.id ? ' on' : '')} style={{ left: pct(k.time) }}
            title={t('timeline.keyTitle', { time: formatTime(k.time) })} onPointerDown={(e) => dragKey(e, k)} />
        ))}
        {keyframes.length === 0 && <em className="keys-hint">{t('timeline.empty')}</em>}
      </div>
      {speeds && <Activity speeds={speeds} title={t('timeline.activity')} />}
      <Playhead clock={clock} duration={duration} />
    </div>
  );
}

function Playhead({ clock, duration }: { clock: PlaybackClock; duration: number }) {
  const { time } = useClock(clock);
  return <div className="head" style={{ left: `${(timeToX(time, duration, 1) * 100).toFixed(4)}%` }} />;
}

/** Thin strip showing how fast the camera was turning: handy to spot shaky passages. */
function Activity({ speeds, title }: { speeds: readonly number[]; title: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = (canvas.width = 600), h = (canvas.height = 20);
    ctx.clearRect(0, 0, w, h);
    const max = 180; // °/s considered "very fast"
    ctx.fillStyle = 'rgba(224, 176, 98, 0.75)';
    for (let x = 0; x < w; x++) {
      const from = Math.floor((x / w) * speeds.length), to = Math.max(from + 1, Math.floor(((x + 1) / w) * speeds.length));
      let peak = 0;
      for (let i = from; i < to; i++) peak = Math.max(peak, speeds[i] ?? 0);
      const bar = Math.min(1, peak / max) * h;
      ctx.fillRect(x, h - bar, 1, bar);
    }
  }, [speeds]);
  return <canvas ref={ref} className="activity" title={title} />;
}

interface TransportProps {
  clock: PlaybackClock;
  duration: number;
  fps: number;
  keyframes: readonly Keyframe[];
  /** Easing being edited: the selected transition, or the one leaving the selected key. */
  easing?: Easing;
  viewEdited: boolean;
  hasKeyframes: boolean;
  keyHint: string;
  onTogglePlay: () => void;
  onStep: (frames: number) => void;
  onJumpKey: (direction: 1 | -1) => void;
  /** Adds (or updates) a key at the playhead, or removes the one already there. */
  onToggleKey: (existing: Keyframe | undefined) => void;
  onClearKeys: () => void;
  onEasing: (easing: Easing) => void;
  onRevert: () => void;
}

/**
 * One button, one icon for both actions: the diamond is filled when the playhead sits on a key
 * (click removes it), hollow otherwise (click adds one). An edited view updates the key instead.
 */
function KeyToggle(p: TransportProps & { time: number }) {
  const t = useT();
  const existing = p.keyframes.find((k) => Math.abs(k.time - p.time) <= 0.5 / p.fps);
  const removes = existing !== undefined && !p.viewEdited;
  const title = removes ? t('transport.removeKeyTitle') : existing ? t('transport.updateKeyTitle') : t('transport.keyTitle');
  return (
    <button className={'key' + (existing ? ' on' : '') + (p.viewEdited ? ' pulse' : '')} onClick={() => p.onToggleKey(existing)} title={title}>
      <Icon name="key" size={12} filled={existing !== undefined} />{removes ? t('transport.removeKey') : t('transport.key')}
    </button>
  );
}

/** Destructive action in two clicks: the button turns red and asks again for a few seconds. */
function ConfirmButton({ icon, label, confirmLabel, onConfirm }: { icon: IconName; label: string; confirmLabel: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button className={'danger' + (armed ? ' armed' : '')} title={label} onBlur={() => setArmed(false)}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      <Icon name={icon} />{armed ? confirmLabel : label}
    </button>
  );
}

export function Transport(p: TransportProps) {
  const t = useT();
  const { time, playing } = useClock(p.clock);
  return (
    <div className="transport">
      <button className="icon-only" onClick={() => p.onJumpKey(-1)} title={t('transport.prevKey')} disabled={!p.hasKeyframes}><Icon name="prevKey" /></button>
      <button className="icon-only" onClick={() => p.onStep(-1)} title={t('transport.prevFrame')}><Icon name="stepBack" /></button>
      <button className="play icon-only" onClick={p.onTogglePlay} title={playing ? t('transport.pause') : t('transport.play')}><Icon name={playing ? 'pause' : 'play'} /></button>
      <button className="icon-only" onClick={() => p.onStep(1)} title={t('transport.nextFrame')}><Icon name="stepForward" /></button>
      <button className="icon-only" onClick={() => p.onJumpKey(1)} title={t('transport.nextKey')} disabled={!p.hasKeyframes}><Icon name="nextKey" /></button>
      <span className="tc">{formatTime(time)} <i>/ {formatTime(p.duration)}</i></span>
      <span className="sep" />
      <KeyToggle {...p} time={time} />
      {p.keyframes.length > 0 && <ConfirmButton icon="clear" label={t('transport.clearKeys')} confirmLabel={t('transport.clearConfirm', { count: p.keyframes.length })} onConfirm={p.onClearKeys} />}
      {p.viewEdited && p.hasKeyframes && <button onClick={p.onRevert} title={t('transport.revertTitle')}><Icon name="revert" />{t('transport.revert')}</button>}
      {p.easing && (
        <>
          <span className="label">{t('transport.transition')}</span>
          <Segmented small value={p.easing} onChange={p.onEasing}
            options={EASINGS.map((e) => ({ value: e, label: easingLabel(t, e), icon: `easing-${e}` as const, title: t('easing.title', { name: easingLabel(t, e) }) }))} />
        </>
      )}
      <em className="hint">{p.keyHint}</em>
    </div>
  );
}
