import type { Gait, Intent } from '../input/intent';
import { neutralIntent } from '../input/intent';
import type { Vec3 } from './course';

/** A replay is a time-based input script, sampled per display frame exactly as live input would be. */
export interface Segment {
  dur: number; // seconds
  move?: [number, number]; // [strafe, forward]
  gait?: Gait;
  jump?: boolean;
  crouch?: boolean;
  crawl?: boolean;
  slide?: boolean;
  dodge?: boolean;
  parry?: boolean;
  precision?: boolean;
  interact?: boolean;
  camYaw?: number; // absolute, radians
  camPitch?: number;
  note?: string;
  /** Hard cut: reposition at the start of this segment (showcase only, never inside a measured test). */
  teleport?: { pos: Vec3; yaw: number };
}
export interface Replay {
  id: string;
  title: string;
  start: { pos: Vec3; yaw: number };
  camYaw: number;
  camPitch?: number;
  segs: Segment[];
  /** map the replay was authored on (default 'yard') */
  map?: 'yard' | 'reedbank';
}

export function replayDuration(r: Replay) {
  return r.segs.reduce((a, s) => a + s.dur, 0);
}

/** Sample the intent at time t (seconds since replay start). */
export function sampleReplay(r: Replay, t: number): { intent: Intent; seg: number; done: boolean } {
  let acc = 0;
  let camYaw = r.camYaw;
  let camPitch = r.camPitch ?? 0.25;
  for (let i = 0; i < r.segs.length; i++) {
    const s = r.segs[i];
    if (s.camYaw !== undefined) camYaw = s.camYaw;
    if (s.camPitch !== undefined) camPitch = s.camPitch;
    if (t < acc + s.dur) {
      const it = neutralIntent(camYaw, camPitch);
      if (s.move) [it.moveX, it.moveZ] = s.move;
      if (s.gait) it.gait = s.gait;
      it.jump = !!s.jump;
      it.crawl = !!s.crawl;
      if (s.slide) it.slideSeq = i + 1;
      if (s.dodge) it.dodgeSeq = i + 1;
      if (s.parry) it.parrySeq = i + 1;
      it.crouch = !!s.crouch || !!s.crawl;
      it.precision = !!s.precision;
      it.interact = !!s.interact;
      return { intent: it, seg: i, done: false };
    }
    acc += s.dur;
  }
  return { intent: neutralIntent(camYaw, camPitch), seg: r.segs.length, done: true };
}
