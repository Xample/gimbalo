import { useT } from '../i18n/i18n';

interface HelpOverlayProps {
  keys: Record<'KeyW' | 'KeyA' | 'KeyS' | 'KeyD' | 'KeyQ' | 'KeyE' | 'KeyR' | 'KeyF', string>;
  onClose: () => void;
}

export function HelpOverlay({ keys: k, onClose }: HelpOverlayProps) {
  const t = useT();
  const rows: Array<[string, string]> = [
    [t('help.space'), t('help.play')],
    ['← →', t('help.step')],
    ['↑ ↓', t('help.keys')],
    [`${k.KeyA} ${k.KeyD}`, t('help.turn')],
    [`${k.KeyW} ${k.KeyS}`, t('help.look')],
    [`${k.KeyQ} ${k.KeyE}`, t('help.roll')],
    [`${k.KeyR} ${k.KeyF} · ${t('help.wheel')}`, t('help.zoom')],
    [t('help.drag'), t('help.dragText')],
    ['K · ↵', t('help.addKey')],
    [t('help.delete'), t('help.deleteKey')],
    ['0', t('help.reset')],
    ['1 2 3', t('help.modes')],
    ['⌘Z · ⇧⌘Z', t('help.undo')],
  ];
  return (
    <div className="modal" onPointerDown={onClose}>
      <div className="dialog help" onPointerDown={(e) => e.stopPropagation()}>
        <h3>{t('help.title')}</h3>
        <dl>{rows.map(([key, text]) => <div key={text}><dt>{key}</dt><dd>{text}</dd></div>)}</dl>
        <div className="actions"><button className="primary" onClick={onClose}>{t('action.ok')}</button></div>
      </div>
    </div>
  );
}
