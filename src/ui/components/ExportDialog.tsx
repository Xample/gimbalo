import { useEffect, useRef, useState } from 'react';
import { evaluateView, LITTLE_PLANET_VIEW, type Keyframe, type ViewState } from '../../core/keyframes/keyframes';
import type { Mat3, Vec3 } from '../../core/math/mat3';
import type { RigCalibration } from '../../core/sphere/fisheye';
import { canExport, ExportCancelled, runExport, type ExportDestination } from '../../media/exporter';
import type { OpenedVideo } from '../../media/openVideo';
import { useT } from '../i18n/i18n';
import { formatTime } from '../logic/timelineMath';
import { Icon, type IconName } from './Icon';
import { Segmented } from './Slider';

type Kind = 'animated' | 'equirectangular' | 'planet';
type Quality = 'standard' | 'high' | 'max';

const SIZES: Record<Kind, ReadonlyArray<readonly [number, number]>> = {
  animated: [[1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]],
  equirectangular: [[1920, 960], [2880, 1440], [3840, 1920]],
  planet: [[1080, 1080], [1440, 1440], [2160, 2160]],
};
const DEFAULT_SIZE: Record<Kind, number> = { animated: 1, equirectangular: 2, planet: 0 };
/** Bits per pixel per frame for H.264. */
const BITS_PER_PIXEL: Record<Quality, number> = { standard: 0.08, high: 0.14, max: 0.22 };

interface ExportDialogProps {
  video: OpenedVideo;
  keyframes: readonly Keyframe[];
  currentView: ViewState;
  rig: RigCalibration;
  correctionAt: (frame: number) => Mat3;
  spinAt: (frame: number) => Vec3;
  onClose: () => void;
}

export function ExportDialog({ video, keyframes, currentView, rig, correctionAt, spinAt, onClose }: ExportDialogProps) {
  const t = useT();
  const [kind, setKind] = useState<Kind>('animated');
  const [sizeIndex, setSizeIndex] = useState(DEFAULT_SIZE.animated);
  const [quality, setQuality] = useState<Quality>('high');
  const [range, setRange] = useState<'all' | 'keys'>('all');
  const [audio, setAudio] = useState(video.hasAudio);
  const [supported, setSupported] = useState<boolean>();
  const [progress, setProgress] = useState<{ done: number; startedAt: number }>();
  const [message, setMessage] = useState<string>();
  const abort = useRef<AbortController>(undefined);

  const [width, height] = SIZES[kind][sizeIndex] ?? SIZES[kind][0]!;
  const bitrate = Math.round(width * height * video.fps * BITS_PER_PIXEL[quality]);
  const canUseKeys = keyframes.length >= 2;
  const start = range === 'keys' && canUseKeys ? keyframes[0]!.time : 0;
  const end = range === 'keys' && canUseKeys ? keyframes[keyframes.length - 1]!.time : video.duration;

  useEffect(() => {
    let alive = true;
    setSupported(undefined);
    canExport(width, height, bitrate).then((ok) => alive && setSupported(ok), () => alive && setSupported(false));
    return () => { alive = false; };
  }, [width, height, bitrate]);

  const chooseKind = (k: Kind) => {
    setKind(k);
    setSizeIndex(DEFAULT_SIZE[k]);
  };

  const viewAt = (time: number): ViewState => {
    const animated = evaluateView(keyframes, time) ?? currentView;
    return kind === 'planet' ? { ...LITTLE_PLANET_VIEW, yaw: animated.yaw } : animated;
  };

  const start_ = async () => {
    const base = video.file.name.replace(/\.[^.]+$/, '');
    const suffix = t(`export.suffix.${kind}`);
    const fileName = `${base}-${suffix}.mp4`;
    let destination: ExportDestination = { kind: 'download', fileName };
    const picker = (window as unknown as { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
    if (picker) {
      try {
        destination = { kind: 'file', handle: await picker({ suggestedName: fileName, types: [{ description: t('export.fileType'), accept: { 'video/mp4': ['.mp4'] } }] }) };
      } catch {
        return; // dialog dismissed
      }
    }
    abort.current = new AbortController();
    setMessage(undefined);
    setProgress({ done: 0, startedAt: performance.now() });
    try {
      await runExport({
        file: video.file, mode: kind === 'equirectangular' ? 'equirectangular' : 'view', width, height, bitrate, start, end,
        includeAudio: audio, rig, viewAt, correctionAt, spinAt, fps: video.fps, signal: abort.current.signal,
        onProgress: throttle((done) => setProgress((p) => (p ? { ...p, done } : p)), 100),
      }, destination);
      setMessage(t('export.done', { file: fileName }));
    } catch (error) {
      setMessage(error instanceof ExportCancelled ? t('export.cancelled') : t('export.failed', { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setProgress(undefined);
    }
  };

  const eta = progress && progress.done > 0.01 ? ((performance.now() - progress.startedAt) / 1000) * (1 / progress.done - 1) : undefined;

  return (
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && !progress && onClose()}>
      <div className="dialog">
        <h3><Icon name="export" />{t('export.title')}</h3>
        <div className="kinds">
          {(['animated', 'equirectangular', 'planet'] as const).map((k) => (
            <KindCard key={k} on={kind === k} onClick={() => chooseKind(k)} icon={KIND_ICONS[k]} title={t(`export.${k}`)} text={t(`export.${k}Text`)} />
          ))}
        </div>
        <div className="form">
          <label>{t('export.size')}</label>
          <Segmented small value={String(sizeIndex)} onChange={(v) => setSizeIndex(Number(v))}
            options={SIZES[kind].map(([w, h], i) => ({ value: String(i), label: `${w}×${h}` }))} />
          <label>{t('export.quality')}</label>
          <Segmented small value={quality} onChange={setQuality} options={[
            { value: 'standard', label: t('export.standard') }, { value: 'high', label: t('export.high') }, { value: 'max', label: t('export.max') },
          ]} />
          <label>{t('export.duration')}</label>
          <Segmented small value={range} onChange={setRange} options={[
            { value: 'all', label: t('export.all', { duration: formatTime(video.duration) }) },
            ...(canUseKeys ? [{ value: 'keys' as const, label: t('export.keys', { duration: formatTime(keyframes[keyframes.length - 1]!.time - keyframes[0]!.time) }) }] : []),
          ]} />
          {video.hasAudio && (<><label>{t('export.sound')}</label><label className="check"><input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} /> {t('export.keepSound')}</label></>)}
        </div>
        <p className="dim">{t('export.summary', { bitrate: (bitrate / 1e6).toFixed(0), size: ((bitrate * (end - start)) / 8 / 1e6).toFixed(0) })}
          {supported === false && <b className="warn"> · {t('export.unsupported')}</b>}
        </p>
        {progress && (
          <div className="progress">
            <div className="bar"><div style={{ transform: `scaleX(${progress.done})` }} /></div>
            <span>{Math.round(progress.done * 100)} %{eta !== undefined && ` · ${t('export.remaining', { time: formatTime(eta) })}`}</span>
          </div>
        )}
        {message && <p className="status">{message}</p>}
        <div className="actions">
          {progress
            ? <button className="danger" onClick={() => abort.current?.abort()}>{t('action.cancel')}</button>
            : <><button className="ghost" onClick={onClose}>{t('action.close')}</button><button className="primary" disabled={supported === false} onClick={start_}><Icon name="export" />{t('action.export')}</button></>}
        </div>
      </div>
    </div>
  );
}

/** At most one call every `ms` (plus the final 100 %): progress fires on every frame. */
function throttle(fn: (done: number) => void, ms: number): (done: number) => void {
  let last = 0;
  return (done) => {
    const now = performance.now();
    if (done >= 1 || now - last >= ms) {
      last = now;
      fn(done);
    }
  };
}

const KIND_ICONS: Record<Kind, IconName> = { animated: 'normal', equirectangular: 'equirect', planet: 'planet' };

function KindCard({ on, onClick, icon, title, text }: { on: boolean; onClick: () => void; icon: IconName; title: string; text: string }) {
  return (
    <button className={'kind' + (on ? ' on' : '')} onClick={onClick}>
      <b><Icon name={icon} />{title}</b>
      <span>{text}</span>
    </button>
  );
}
