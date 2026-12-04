import { formatTime } from '../lib/utils';

interface Props {
  now: number;
  duration: number;
  playing: boolean;
  volume: number;
  audioName: string;
  onToggle: () => void;
  onStop: () => void;
  onSeek: (t: number) => void;
  onVolume: (v: number) => void;
}

export function Transport({ now, duration, playing, volume, audioName, onToggle, onStop, onSeek, onVolume }: Props) {
  return (
    <div className="transport">
      <button className="ghost" title="Stop" onClick={onStop}>
        ■
      </button>
      <button className="play" title="Play / Pause (Space)" onClick={onToggle}>
        {playing ? '❚❚' : '▶'}
      </button>
      <div className="timecode">
        {formatTime(now)} <span className="muted">/ {formatTime(duration)}</span>
      </div>
      <input
        className="seek"
        type="range"
        min={0}
        max={duration || 1}
        step={0.01}
        value={Math.min(now, duration || 1)}
        onChange={(e) => onSeek(Number(e.target.value))}
        disabled={!duration}
      />
      <span className="tag" title={audioName}>
        {audioName || 'no audio'}
      </span>
      <span style={{ color: 'var(--muted)' }}>🔊</span>
      <input
        className="vol"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(e) => onVolume(Number(e.target.value))}
      />
    </div>
  );
}
