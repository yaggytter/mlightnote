import { useEffect, useRef, useState } from "react";
import { SoundFontDownloadError } from "../../services/audio/soundFontAsset";
import { Icon } from "../../shared/ui/Icon";

const BYTES_PER_MB = 1_000_000;

export interface HighQualitySynthControl {
  /** Size of the download, or null when this site ships no SoundFont. */
  downloadBytes: number | null;
  /** Already loaded: switching on costs nothing more. */
  isLoaded(): boolean;
  enable(consented: boolean, onProgress: (ratio: number) => void): Promise<boolean>;
  disable(): void;
}

type ToggleState = { kind: "off" } | { kind: "loading"; percent: number } | { kind: "on" };

function failureReason(e: unknown): string {
  return e instanceof SoundFontDownloadError
    ? "音源をダウンロードできませんでした。通信状態を確認してください。"
    : "このブラウザで高音質シンセを開始できませんでした。";
}

// Ontology: actionTypes.setHighQualitySynth (REQ-022, REQ-023)
export function HighQualitySynthToggle({ control }: { control: HighQualitySynthControl }) {
  const [state, setState] = useState<ToggleState>({ kind: "off" });
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the latest attempt may change the toggle (off, then on again while loading).
  const attempt = useRef(0);
  const available = control.downloadBytes !== null;

  const enable = async (consented: boolean) => {
    const mine = ++attempt.current;
    setAsking(false);
    setError(null);
    setState(control.isLoaded() ? { kind: "on" } : { kind: "loading", percent: 0 });
    try {
      const enabled = await control.enable(consented, (ratio) => {
        if (attempt.current === mine) setState({ kind: "loading", percent: Math.floor(ratio * 100) });
      });
      if (attempt.current === mine) setState({ kind: enabled ? "on" : "off" });
    } catch (e) {
      if (attempt.current !== mine) return;
      setState({ kind: "off" });
      setError(`${failureReason(e)}内蔵シンセで再生します。`);
    }
  };

  const toggle = () => {
    if (state.kind !== "off") {
      attempt.current++;
      control.disable();
      setState({ kind: "off" });
    } else if (control.isLoaded()) {
      void enable(false);
    } else {
      setAsking(true);
    }
  };

  return (
    <span className="transport-options__group">
      <button
        type="button"
        className="toggle"
        aria-pressed={state.kind !== "off"}
        disabled={!available}
        onClick={toggle}
        title={available ? "SoundFont の楽器音で鳴らす" : "このサイトには高音質シンセの音源が含まれていません"}
      >
        <Icon name="volume" />
        <span>高音質シンセ</span>
      </button>
      {!available && <span className="transport-options__note">音源なし</span>}
      {state.kind === "loading" && <span className="transport-options__note">{state.percent < 100 ? `読み込み中 ${state.percent}%` : "準備中…"}</span>}
      {error && (
        <span className="transport-options__note" role="alert">
          {error}
        </span>
      )}
      {asking && control.downloadBytes !== null && (
        <ConsentDialog downloadBytes={control.downloadBytes} onAccept={() => void enable(true)} onCancel={() => setAsking(false)} />
      )}
    </span>
  );
}

function ConsentDialog({ downloadBytes, onAccept, onCancel }: { downloadBytes: number; onAccept: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const megabytes = Math.ceil(downloadBytes / BYTES_PER_MB);
  return (
    // Keys pressed here are the dialog's, not playback shortcuts (Space).
    <dialog ref={ref} className="consent-dialog" onClose={onCancel} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="synth-consent-title">
      <h2 id="synth-consent-title">高音質シンセを使いますか？</h2>
      <p>実際の楽器の音を使って再生します。使う前に次の点をご確認ください。</p>
      <ul>
        <li>
          <strong>約 {megabytes} MB の通信が発生します。</strong>モバイル回線ではご注意ください。
        </li>
        <li>
          <strong>メモリを多く使います。</strong>パートの多い曲や、スマートフォンなどでは、動作が重くなったり音が途切れたりすることがあります。
        </li>
      </ul>
      <p>通信するのは音源の読み込みだけで、楽譜は送信しません。いつでもオフにして内蔵シンセに戻せます。</p>
      <div className="consent-dialog__actions">
        <button type="button" className="button" onClick={onCancel}>
          キャンセル
        </button>
        <button type="button" className="button button--primary" onClick={onAccept}>
          読み込んで使う
        </button>
      </div>
    </dialog>
  );
}
