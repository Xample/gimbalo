import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_VIEW, evaluateView, moveKeyframe, normalizeView, removeKeyframe, updateKeyframe, upsertKeyframe, type Easing, type ViewState } from '../core/keyframes/keyframes';
import { DEG, IDENTITY, type Mat3, type Vec3 } from '../core/math/mat3';
import { newProject, parseProject, parseRig, refinementKey, RIG_STORAGE_KEY, storageKey, type Project } from '../core/project/project';
import { jitterAmount, refinementPath } from '../core/stabilize/refine';
import { analyzeStability } from '../media/analyzeStability';
import type { RigCalibration } from '../core/sphere/fisheye';
import type { OutputMode, SceneInput } from '../core/sphere/scene';
import { autoAlign, toGray, type GrayImage } from '../core/stitch/autoAlign';
import { openVideo, type OpenedVideo } from '../media/openVideo';
import { generateThumbnails, type Thumbnail } from '../media/thumbnails';
import { PlaybackClock, useClock } from './clock';
import { DropScreen, Logo } from './components/DropScreen';
import { ExportDialog } from './components/ExportDialog';
import { Gizmo } from './components/Gizmo';
import { HelpOverlay } from './components/HelpOverlay';
import { Icon, type IconName } from './components/Icon';
import { Inspector, type RefineState } from './components/Inspector';
import { LanguagePicker } from './components/LanguagePicker';
import { Segmented } from './components/Slider';
import { EASINGS, Timeline, Transport, type Selection } from './components/Timeline';
import { Viewer } from './components/Viewer';
import { useT } from './i18n/i18n';
import { commit, createHistory, redo, undo, type History } from './logic/history';
import { keyToAction } from './logic/keyboard';
import { formatTime, neighbourKeyframe, snapToFrame } from './logic/timelineMath';
import { applyNudge, applyPreset } from './logic/viewControls';
import { DONATE_URL, REPOSITORY_URL } from './links';
import { useFileDrop } from './useFileDrop';
import { useKeyLabels } from './useKeyLabels';

const MODES: ReadonlyArray<{ mode: OutputMode; icon: IconName }> = [
  { mode: 'view', icon: 'eye' },
  { mode: 'equirectangular', icon: 'equirect' },
  { mode: 'fisheye', icon: 'fisheye' },
];

export function App() {
  const t = useT();
  const [video, setVideo] = useState<OpenedVideo>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string>();
  const [history, setHistory] = useState<History<Project>>();
  const [manualView, setManualView] = useState<ViewState | null>(null);
  const [mode, setMode] = useState<OutputMode>('view');
  const [selection, setSelection] = useState<Selection>();
  const [lensesOpen, setLensesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [thumbnails, setThumbnails] = useState<Thumbnail[]>([]);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const clock = useMemo(() => new PlaybackClock(), []);
  const keyLabels = useKeyLabels();

  const project = history?.present;
  const keyframes = useMemo(() => project?.keyframes ?? [], [project]);
  const [analysis, setAnalysis] = useState<{ progress: number; abort: AbortController }>();

  // Image-based refinement, only while the settings it was measured with are unchanged.
  const refinementState: RefineState = !project?.refinement ? 'none'
    : project.refinement.basedOn === refinementKey(project.stabilization, project.rig) ? 'ready' : 'stale';
  const refinement = useMemo(() => {
    if (!project?.refinement || refinementState !== 'ready' || project.stabilization.imageSmoothing <= 0 || !video) return undefined;
    return refinementPath(toVectors(project.refinement.residuals), project.stabilization.imageSmoothing * video.fps);
  }, [project?.refinement, project?.stabilization.imageSmoothing, refinementState, video]);
  const meanResidual = useMemo(() => {
    const r = project?.refinement?.residuals;
    if (!r?.length || !video) return undefined;
    return jitterAmount(toVectors(r), 0.4 * video.fps) / DEG;
  }, [project?.refinement, video]);

  // Refs read by the render loop and the keyboard handler, which must not re-subscribe.
  const live = useRef({ project, manualView, video, mode, refinement });
  live.current = { project, manualView, video, mode, refinement };

  const viewAt = useCallback((time: number): ViewState => {
    const { project: p, manualView: manual } = live.current;
    return manual ?? (p ? evaluateView(p.keyframes, time) : undefined) ?? DEFAULT_VIEW;
  }, []);

  const correctionAt = useCallback((frame: number): Mat3 => {
    const { project: p, video: v, refinement: r } = live.current;
    return v?.orientation && p ? v.orientation.correction(frame, p.stabilization, r) : IDENTITY;
  }, []);

  const spinAt = useCallback((frame: number): Vec3 => {
    const { project: p, video: v } = live.current;
    return v?.orientation && p ? v.orientation.spin(frame, p.stabilization) : [0, 0, 0];
  }, []);

  const sceneAt = useCallback((time: number, aspect: number): SceneInput => {
    const frame = Math.round(time * (live.current.video?.fps ?? 30));
    return { mode: live.current.mode, view: viewAt(time), correction: correctionAt(frame), spin: spinAt(frame), rig: live.current.project!.rig, aspect };
  }, [viewAt, correctionAt, spinAt]);

  // ---- project edits -------------------------------------------------------------------
  const edit = useCallback((change: (p: Project) => Project, group?: string) => {
    setHistory((h) => (h ? commit(h, change(h.present), group) : h));
  }, []);

  const changeView = useCallback((update: (v: ViewState) => ViewState) => {
    setManualView((current) => normalizeView(update(current ?? viewAt(clock.get().time))));
  }, [viewAt, clock]);

  const setRig = useCallback((rig: RigCalibration, group: string) => edit((p) => ({ ...p, rig }), `rig-${group}`), [edit]);

  const setEasing = useCallback((id: string, easing: Easing) => {
    edit((p) => ({ ...p, keyframes: updateKeyframe(p.keyframes, id, { easing }) }));
  }, [edit]);

  // ---- open / persist ------------------------------------------------------------------
  const open = async (file: File) => {
    setOpening(true);
    setError(undefined);
    try {
      const opened = await openVideo(file);
      if (video) URL.revokeObjectURL(video.url);
      setHistory(createHistory(loadProject({ name: file.name, size: file.size })));
      setVideo(opened);
      setManualView(null);
      setSelection(undefined);
      clock.set({ time: 0, frame: 0, playing: false });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(false);
    }
  };

  const openRef = useRef(open);
  openRef.current = open;
  const dropFile = useCallback((file: File) => {
    videoEl?.pause();
    void openRef.current(file);
  }, [videoEl]);
  const draggingFile = useFileDrop(dropFile, video !== undefined && !exportOpen);

  // Development helper: /?src=/@fs/absolute/path.MP4 opens a local file without the picker.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const src = new URLSearchParams(location.search).get('src');
    if (!src) return;
    void fetch(src).then((r) => r.blob()).then((blob) => open(new File([blob], src.split('/').pop() ?? 'video.mp4', { type: 'video/mp4' })));
  }, []);

  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(storageKey(project.video), JSON.stringify(project));
        localStorage.setItem(RIG_STORAGE_KEY, JSON.stringify(project.rig));
      } catch { /* storage full or disabled: the session still works */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [project]);

  // ---- playback ------------------------------------------------------------------------
  useEffect(() => {
    if (!videoEl) return;
    const sync = () => clock.set({ playing: !videoEl.paused });
    videoEl.addEventListener('play', sync);
    videoEl.addEventListener('pause', sync);
    return () => {
      videoEl.removeEventListener('play', sync);
      videoEl.removeEventListener('pause', sync);
    };
  }, [videoEl, clock]);

  const seek = useCallback((time: number) => {
    const v = live.current.video;
    if (!videoEl || !v) return;
    const target = Math.min(Math.max(0, snapToFrame(time, v.fps)), Math.max(0, v.duration - 1 / v.fps));
    videoEl.currentTime = target + 0.25 / v.fps; // land safely inside the frame
    clock.set({ time: target, frame: Math.round(target * v.fps) });
    if (live.current.project?.keyframes.length) setManualView(null);
  }, [videoEl, clock]);

  const togglePlay = useCallback(() => {
    if (!videoEl) return;
    if (videoEl.paused) {
      if (live.current.project?.keyframes.length) setManualView(null);
      if (videoEl.ended) videoEl.currentTime = 0;
      void videoEl.play();
    } else {
      videoEl.pause();
    }
  }, [videoEl]);

  const step = useCallback((frames: number) => {
    videoEl?.pause();
    seek(clock.get().time + frames / (live.current.video?.fps ?? 30));
  }, [videoEl, seek, clock]);

  const jumpKey = useCallback((direction: 1 | -1) => {
    const target = neighbourKeyframe(live.current.project?.keyframes ?? [], clock.get().time, direction);
    if (target) {
      videoEl?.pause();
      seek(target.time);
      setSelection({ kind: 'key', id: target.id });
    }
  }, [seek, clock, videoEl]);

  // ---- keyframes -----------------------------------------------------------------------
  const addKeyframe = useCallback(() => {
    const v = live.current.video;
    const p = live.current.project;
    if (!v || !p) return;
    const time = snapToFrame(clock.get().time, v.fps);
    const next = upsertKeyframe(p.keyframes, time, viewAt(time), crypto.randomUUID(), 0.5 / v.fps);
    const added = next.find((k) => Math.abs(k.time - time) <= 0.5 / v.fps);
    edit((current) => ({ ...current, keyframes: next }));
    if (added) setSelection({ kind: 'key', id: added.id });
    setManualView(null);
  }, [clock, edit, viewAt]);

  const deleteKeyframe = useCallback(() => {
    const v = live.current.video;
    const underPlayhead = v && live.current.project?.keyframes.find((k) => Math.abs(k.time - clock.get().time) <= 0.5 / v.fps);
    const id = selection?.kind === 'key' ? selection.id : underPlayhead?.id;
    if (!id) return;
    edit((p) => ({ ...p, keyframes: removeKeyframe(p.keyframes, id) }));
    setSelection(undefined);
  }, [edit, selection, clock]);

  // ---- keyboard ------------------------------------------------------------------------
  useEffect(() => {
    if (!video) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(target.tagName) && (target as HTMLInputElement).type !== 'range') return;
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
        e.preventDefault();
        setHistory((h) => (h ? (e.shiftKey ? redo(h) : undo(h)) : h));
        return;
      }
      if (exportOpen) return;
      const action = keyToAction(e, video.fps);
      if (!action) return;
      e.preventDefault();
      switch (action.type) {
        case 'togglePlay': return togglePlay();
        case 'step': return step(action.frames);
        case 'jump':
          if (action.to === 'start') return seek(0);
          if (action.to === 'end') return seek(video.duration);
          return jumpKey(action.to === 'nextKey' ? 1 : -1);
        case 'nudge': return changeView((v) => applyNudge(v, action.axis, action.direction, action.large));
        case 'keyframe': return addKeyframe();
        case 'deleteKeyframe': return deleteKeyframe();
        case 'resetView': return changeView((v) => ({ ...v, yaw: 0, pitch: 0, roll: 0 }));
        case 'mode': return setMode(action.mode);
        case 'help': return setHelpOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [video, exportOpen, togglePlay, step, seek, jumpKey, changeView, addKeyframe, deleteKeyframe]);

  // ---- thumbnails ----------------------------------------------------------------------
  const stabilizationKey = project ? JSON.stringify([project.stabilization, project.rig]) : '';
  useEffect(() => {
    if (!video || !live.current.project) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const fresh: Thumbnail[] = [];
      const count = 14;
      const times = Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * video.duration);
      generateThumbnails({
        file: video.file, times, width: 192, height: 108, rig: live.current.project!.rig,
        view: { yaw: 0, pitch: 0, roll: 0, fov: 110, distortion: 0.4 },
        correctionAt: (time) => correctionAt(Math.round(time * video.fps)),
        signal: controller.signal,
        onThumbnail: (thumb) => {
          fresh.push(thumb);
          if (fresh.length === count) setThumbnails((old) => { old.forEach((o) => URL.revokeObjectURL(o.url)); return [...fresh]; });
        },
      }).catch(() => undefined);
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [video, stabilizationKey, correctionAt]);

  const speeds = useMemo(() => video?.orientation?.angularSpeeds(), [video]);

  // ---- stability analysis (GPU, in a worker) ------------------------------------------
  const runAnalysis = async () => {
    if (!video || !project) return;
    const abort = new AbortController();
    setAnalysis({ progress: 0, abort });
    const basedOn = refinementKey(project.stabilization, project.rig);
    try {
      const result = await analyzeStability(video, project.rig, project.stabilization, (progress) => setAnalysis({ progress, abort }), abort.signal);
      edit((p) => ({ ...p, refinement: { residuals: result.residuals.flat(), basedOn } }));
      if (import.meta.env.DEV) console.info(`[gimbalo] analysis: ${result.millisecondsPerFrame.toFixed(1)} ms/frame`);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAnalysis(undefined);
    }
  };

  // ---- auto alignment ------------------------------------------------------------------
  const runAutoAlign = async () => {
    if (!videoEl || !project || !video) throw new Error(t('error.noFrame'));
    // Several frames spread over the clip: a hand or a passer-by close to the seam (parallax)
    // would otherwise bias the result.
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const resumeAt = clock.get().time;
    videoEl.pause();
    const frames: GrayImage[] = [];
    for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      await seekAndWait(videoEl, share * video.duration);
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      frames.push(toGray(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height));
    }
    seek(resumeAt);
    await new Promise((r) => setTimeout(r, 30)); // let the "analysing" message paint
    const result = autoAlign(frames, project.rig, { fitFov: true });
    setRig(result.rig, 'auto');
    return result;
  };

  // ---- render --------------------------------------------------------------------------
  if (!video || !project) {
    return <DropScreen busy={opening} error={error} onFile={open} />;
  }

  // The transition being edited: the selected one, or the one leaving the selected key.
  const easingOwner = selection && keyframes.find((k) => k.id === selection.id);
  const hasOutgoing = easingOwner !== undefined && keyframes.some((k) => k.time > easingOwner.time);
  const viewEdited = manualView !== null && keyframes.length > 0;

  const projectTools = (
    <div className="project-tools">
      <button onClick={() => downloadJson(project, `${video.file.name.replace(/\.[^.]+$/, '')}.gimbalo.json`)}><Icon name="floppy" />{t('project.save')}</button>
      <label className="button"><Icon name="folderOpen" />{t('project.load')}<input type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
          const loaded = parseProject(JSON.parse(await file.text()));
          edit(() => ({ ...loaded, video: project.video }));
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }} /></label>
      <p className="dim small">{t('project.autosave')}</p>
    </div>
  );

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand"><Logo />Gimbalo</span>
        <span className="file" title={video.file.name}>{video.file.name}</span>
        <span className="meta">
          {video.width}×{video.height} · {video.fps.toFixed(2)} {t('unit.fps')} · {formatTime(video.duration)}
          {video.metadata?.captureDate && ` · ${video.metadata.captureDate}`}
        </span>
        <span className={'badge' + (video.orientation ? ' good' : '')} title={video.orientation ? t('gyro.foundTitle') : t('gyro.noneTitle')}>
          {video.orientation ? t('gyro.found', { count: video.orientation.length }) : t('gyro.none')}
        </span>
        <span className="grow" />
        <Segmented value={mode} onChange={setMode}
          options={MODES.map(({ mode: m, icon }, i) => ({ value: m, icon, label: t(`mode.${m}`), title: `${t(`mode.${m}`)} (${i + 1})` }))} />
        <label className="button" title={t('top.openTitle')}><Icon name="open" />{t('top.open')}<input type="file" accept="video/mp4,.mp4,.MP4" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f); }} /></label>
        <button className="primary" onClick={() => { videoEl?.pause(); setExportOpen(true); }}><Icon name="export" />{t('top.export')}</button>
        <LanguagePicker />
        <button className="icon-only" onClick={() => setHelpOpen(true)} title={t('top.help')}><Icon name="help" /></button>
        {DONATE_URL && <a className="button icon-only donate" href={DONATE_URL} target="_blank" rel="noreferrer" title={t('top.donate')}><Icon name="heart" /></a>}
        {REPOSITORY_URL && <a className="button icon-only" href={REPOSITORY_URL} target="_blank" rel="noreferrer" title={t('top.source')}><Icon name="code" /></a>}
      </header>

      <main className="stage">
        <video ref={setVideoEl} src={video.url} className="source" playsInline preload="auto" crossOrigin="anonymous" />
        {videoEl && (
          <Viewer video={videoEl} fps={video.fps} clock={clock} mode={mode} showGuides={lensesOpen || mode === 'fisheye'}
            sceneAt={sceneAt} onViewChange={changeView}>
            <Overlays clock={clock} mode={mode} viewAt={viewAt} edited={viewEdited}
              onReset={() => changeView((v) => ({ ...v, yaw: 0, pitch: 0, roll: 0 }))} />
          </Viewer>
        )}
        <LiveInspector clock={clock} viewAt={viewAt} project={project} hasGyro={!!video.orientation}
          onView={(patch) => changeView((v) => ({ ...v, ...patch }))}
          onPreset={(preset) => changeView((v) => applyPreset(v, preset))}
          onStabilization={(patch, group) => edit((p) => ({ ...p, stabilization: { ...p.stabilization, ...patch } }), `stab-${group}`)}
          refine={{ state: refinementState, progress: analysis?.progress, meanResidual }}
          onAnalyse={runAnalysis} onCancelAnalysis={() => analysis?.abort.abort()}
          onRig={setRig} lensesOpen={lensesOpen} onLensesOpen={setLensesOpen} onAutoAlign={runAutoAlign} projectTools={projectTools} />
      </main>

      <footer className="timeline">
        <Transport clock={clock} duration={video.duration} fps={video.fps} keyframes={keyframes} viewEdited={viewEdited} hasKeyframes={keyframes.length > 0}
          easing={hasOutgoing ? easingOwner.easing : undefined}
          onTogglePlay={togglePlay} onStep={step} onJumpKey={jumpKey}
          onToggleKey={(existing) => {
            if (existing && !viewEdited) {
              edit((p) => ({ ...p, keyframes: removeKeyframe(p.keyframes, existing.id) }));
              setSelection(undefined);
            } else addKeyframe();
          }}
          onClearKeys={() => { edit((p) => ({ ...p, keyframes: [] })); setSelection(undefined); }}
          onRevert={() => setManualView(null)} onEasing={(easing) => easingOwner && setEasing(easingOwner.id, easing)}
          keyHint={t('transport.hint', { move: `${keyLabels.KeyW}${keyLabels.KeyA}${keyLabels.KeyS}${keyLabels.KeyD}`, roll: `${keyLabels.KeyQ}/${keyLabels.KeyE}` })} />
        <Timeline duration={video.duration} fps={video.fps} clock={clock} keyframes={keyframes} selection={selection}
          thumbnails={thumbnails} speeds={speeds} onSeek={(time) => { videoEl?.pause(); seek(time); }} onSelect={setSelection}
          onMoveKeyframe={(id, time) => edit((p) => ({ ...p, keyframes: moveKeyframe(p.keyframes, id, time, 1 / video.fps) }), `move-${id}`)}
          onCycleEasing={(id) => {
            const key = keyframes.find((k) => k.id === id);
            if (key) setEasing(id, EASINGS[(EASINGS.indexOf(key.easing) + 1) % EASINGS.length]!);
          }} />
      </footer>

      {exportOpen && <ExportDialog video={video} keyframes={keyframes} currentView={viewAt(clock.get().time)} rig={project.rig} correctionAt={correctionAt} spinAt={spinAt} onClose={() => setExportOpen(false)} />}
      {draggingFile && <div className="drop-overlay"><div><Icon name="open" size={28} /><b>{t('drop.overlay')}</b><span>{video.file.name}</span></div></div>}
      {error && <div className="toast" role="alert" onClick={() => setError(undefined)}>{error}</div>}
      {helpOpen && <HelpOverlay keys={keyLabels} onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

function Overlays({ clock, mode, viewAt, edited, onReset }: { clock: PlaybackClock; mode: OutputMode; viewAt: (t: number) => ViewState; edited: boolean; onReset: () => void }) {
  const t = useT();
  const { time } = useClock(clock);
  return (
    <>
      <div className="ov-tl"><b>{t(`mode.${mode}`)}</b>{edited && <span>{t('overlay.edited')}</span>}</div>
      <div className="ov-tr">{formatTime(time)}</div>
      {mode === 'fisheye' && <><div className="ov-lens a">A</div><div className="ov-lens b">B</div></>}
      {mode === 'view' && <Gizmo view={viewAt(time)} onReset={onReset} />}
    </>
  );
}

type LiveInspectorProps = Omit<React.ComponentProps<typeof Inspector>, 'view' | 'stabilization' | 'rig' | 'project'> & {
  clock: PlaybackClock;
  viewAt: (time: number) => ViewState;
  project: Project;
  projectTools: React.ReactNode;
};

/** The inspector shows the view at the playhead, so it follows the clock. */
function LiveInspector({ clock, viewAt, project, projectTools, ...rest }: LiveInspectorProps) {
  const { time } = useClock(clock);
  return <Inspector {...rest} view={viewAt(time)} stabilization={project.stabilization} rig={project.rig} project={projectTools} />;
}

function loadProject(video: { name: string; size: number }): Project {
  try {
    const saved = localStorage.getItem(storageKey(video));
    if (saved) return { ...parseProject(JSON.parse(saved)), video };
  } catch { /* corrupted or unavailable storage: start fresh */ }
  let rig: RigCalibration | undefined;
  try {
    const savedRig = localStorage.getItem(RIG_STORAGE_KEY);
    if (savedRig) rig = parseRig(JSON.parse(savedRig));
  } catch { /* ignore */ }
  return newProject(video, rig);
}

function toVectors(flat: readonly number[]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i + 2 < flat.length; i += 3) out.push([flat[i]!, flat[i + 1]!, flat[i + 2]!]);
  return out;
}

function seekAndWait(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { video.removeEventListener('seeked', done); resolve(); };
    video.addEventListener('seeked', done);
    video.currentTime = time;
  });
}

function downloadJson(data: unknown, fileName: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
