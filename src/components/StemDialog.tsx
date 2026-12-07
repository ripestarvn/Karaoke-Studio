import { useCallback, useEffect, useRef, useState } from 'react';
import { base64ToFile } from '../lib/ytdlp';
import { stemsBridge, type StemDone, type StemProbe } from '../lib/stems';

/**
 * Vocal / instrumental separation with the MDX-Net models that Ultimate Vocal
 * Remover installs. Runs on this machine: the audio is handed to the main
 * process, separated, and the stems come back as MP3 files.
 */
export function StemDialog({
  audio,
  audioName,
  onClose,
  onUse,
}: {
  /** Data URL of the loaded track, or '' when no audio is open. */
  audio: string;
  audioName: string;
  onClose: () => void;
  onUse: (file: File) => void;
}) {
  const bridge = stemsBridge();
  const [probe, setProbe] = useState<StemProbe | null>(null);
  const [model, setModel] = useState('');
  const [job, setJob] = useState<{ id: string; percent: number; stage: string } | null>(null);
  const [done, setDone] = useState<StemDone | null>(null);
  const [error, setError] = useState('');
  const [using, setUsing] = useState(false);
  const jobRef = useRef('');

  useEffect(() => {
    if (!bridge) return;
    void bridge.probe().then((result) => {
      setProbe(result);
      if (result.models[0]) setModel((current) => current || result.models[0].file);
    });
    const offProgress = bridge.onProgress((payload) => {
      if (payload.jobId !== jobRef.current) return;
      setJob({ id: payload.jobId, percent: payload.percent, stage: payload.stage });
    });
    const offDone = bridge.onDone((payload) => {
      if (payload.jobId !== jobRef.current) return;
      jobRef.current = '';
      setJob(null);
      setDone(payload.ok ? payload : null);
      if (!payload.ok && !payload.canceled) setError(payload.error || 'Separation failed.');
    });
    return () => {
      offProgress();
      offDone();
    };
  }, [bridge]);

  const start = useCallback(async () => {
    if (!bridge || !model || !audio || job) return;
    setError('');
    setDone(null);
    try {
      const result = await bridge.start({ audio, name: audioName || 'audio.mp3', modelFile: model });
      if (!result.ok || !result.jobId) {
        setError(result.error || 'Could not start the separation.');
        return;
      }
      jobRef.current = result.jobId;
      setJob({ id: result.jobId, percent: 0, stage: 'Starting…' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the separation.');
    }
  }, [bridge, model, audio, audioName, job]);

  const use = useCallback(
    (file: { data: string; name: string; mime: string }) => {
      setUsing(true);
      try {
        onUse(base64ToFile(file.data, file.name, file.mime));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load that stem.');
      } finally {
        setUsing(false);
      }
    },
    [onUse],
  );

  const canStart = !!bridge && !!model && !!audio && !job;

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog" style={{ width: 620 }}>
        <h2>Separate vocals and instrumental</h2>
        <div className="body">
          {!bridge && (
            <div className="yt-note">
              Stem separation works in the desktop app, where it can run the MDX-Net models on this machine.
            </div>
          )}

          {bridge && !audio && (
            <div className="yt-note">Load an audio track first, then come back to separate it.</div>
          )}

          {bridge && probe && (
            <>
              {!probe.ffmpeg && <div className="yt-note warn">ffmpeg is missing from this build, so audio cannot be decoded.</div>}
              {probe.models.length === 0 ? (
                <div className="yt-note warn">
                  <div>
                    No MDX-Net model was found. Install <b>Ultimate Vocal Remover</b> (its models live in
                    <code> models/MDX_Net_Models</code>), or download a model from{' '}
                    <code>huggingface.co/Derur/UVR-models</code> and pick the .onnx file here. This build runs{' '}
                    <b>UVR-MDX-NET Inst HQ 5</b> and <b>UVR-MDX-NET Karaoke 2</b>.
                  </div>
                </div>
              ) : (
                <label className="yt-field" style={{ marginTop: 0 }}>
                  <span>Separator</span>
                  <select value={model} onChange={(e) => setModel(e.target.value)} disabled={!!job}>
                    {probe.models.map((entry) => (
                      <option key={entry.file} value={entry.file}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="row" style={{ marginTop: 8 }}>
                <button disabled={!!job} onClick={() => void bridge.choose().then(() => bridge.probe().then((result) => {
                  setProbe(result);
                  if (result.models[0] && !result.models.some((m) => m.file === model)) setModel(result.models[0].file);
                }))}>
                  Choose model file…
                </button>
              </div>
            </>
          )}

          <div className="muted" style={{ marginTop: 10 }}>
            The track is split into two files: <b>Instrumental</b> (music only) and <b>Vocals</b> (voice only). Both
            are saved to your Downloads folder. Separation runs on this CPU, so expect roughly a minute per minute of
            audio.
          </div>

          {job ? (
            <div className="yt-download" style={{ marginTop: 12 }}>
              <div className="progress">
                <div style={{ width: `${Math.max(0, Math.min(100, job.percent))}%` }} />
              </div>
              <div className="yt-download-line">
                <span className="muted">
                  {job.stage} {job.percent > 0 ? `${job.percent}%` : ''}
                </span>
                <button onClick={() => void bridge?.cancel(job.id)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button className="primary" style={{ marginTop: 12 }} disabled={!canStart} onClick={() => void start()}>
              Separate track
            </button>
          )}

          {done?.ok && done.files && (
            <div className="yt-done" style={{ marginTop: 12 }}>
              {done.files.map((file) => (
                <div key={file.stem} className="yt-saved">
                  <div>
                    <b>{file.stem === 'vocals' ? 'Vocals' : 'Instrumental'}</b> saved to Downloads: {file.name}
                  </div>
                  <div className="row">
                    <button disabled={using} onClick={() => use(file)}>
                      {using ? 'Loading…' : 'Use this track'}
                    </button>
                    <button className="ghost" onClick={() => void bridge?.reveal(file.path)}>
                      Open folder
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {error && <div className="yt-error">{error}</div>}
        </div>
        <div className="foot">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
