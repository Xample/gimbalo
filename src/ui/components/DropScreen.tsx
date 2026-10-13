import { useRef, useState } from 'react';
import { useT } from '../i18n/i18n';
import { Icon } from './Icon';
import { LanguagePicker } from './LanguagePicker';
import { DONATE_URL, REPOSITORY_URL } from '../links';

interface DropScreenProps {
  busy: boolean;
  error?: string;
  onFile: (file: File) => void;
}

/** 10 s Mi Sphere clip with its gyroscope track, shipped with the site (see scripts/make-sample.ts). */
export const SAMPLE_URL = 'samples/VID_20181027_191658AA_sample.MP4';

/** First screen: drop or pick a Mi Sphere video. Nothing ever leaves the computer. */
export function DropScreen({ busy, error, onFile }: DropScreenProps) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const promises = [['drop.level', 'drop.levelText'], ['drop.reframe', 'drop.reframeText'], ['drop.export', 'drop.exportText'], ['drop.local', 'drop.localText']] as const;
  return (
    <div className={'drop' + (over ? ' over' : '')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}>
      <div className="drop-lang"><LanguagePicker /></div>
      <div className="drop-card">
        <Logo className="drop-logo" />
        <h1>Gimbalo</h1>
        <p className="lead" dangerouslySetInnerHTML={{ __html: t('app.tagline') }} />
        <button className="primary big" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="open" size={16} />{busy ? t('drop.opening') : t('drop.open')}
        </button>
        <p className="dim">{t('drop.or', { file: 'VID_…AA.MP4' })}</p>
        <button className="ghost sample" disabled={busy || loadingSample} onClick={async () => {
          setLoadingSample(true);
          try {
            const blob = await (await fetch(SAMPLE_URL)).blob();
            onFile(new File([blob], SAMPLE_URL.split('/').pop()!, { type: 'video/mp4' }));
          } finally {
            setLoadingSample(false);
          }
        }}><Icon name="play" size={12} />{loadingSample ? t('drop.opening') : t('drop.sample')}</button>
        {error && <p className="error">{error}</p>}
        <ul className="promises">
          {promises.map(([title, text]) => <li key={title}><b>{t(title)}</b> — {t(text)}</li>)}
        </ul>
        <footer className="drop-links">
          {DONATE_URL && <a href={DONATE_URL} target="_blank" rel="noreferrer" className="donate-link"><Icon name="heart" />{t('top.donate')}</a>}
          {REPOSITORY_URL && <a href={REPOSITORY_URL} target="_blank" rel="noreferrer"><Icon name="code" />{t('top.source')}</a>}
        </footer>
        <input ref={input} type="file" accept="video/mp4,.mp4,.MP4" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }} />
      </div>
    </div>
  );
}

/** A sphere held level by a gimbal ring. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="20" />
      <ellipse cx="32" cy="32" rx="20" ry="7" />
      <path d="M6 32a26 26 0 0 1 52 0" className="logo-ring" />
      <circle cx="6" cy="32" r="3" className="logo-dot" />
      <circle cx="58" cy="32" r="3" className="logo-dot" />
    </svg>
  );
}
