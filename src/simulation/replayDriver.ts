import { DT } from '../config/movement';
import type { MotorTelemetry } from '../motor/motor';
import { sampleReplay, replayDuration, type Replay } from './replay';
import type { YardSim } from './yardSim';
import type { Intent } from '../input/intent';

/**
 * Drives a YardSim from a replay.
 * mode 'tick' (default): fixed-step input playback — the script is sampled at each physics tick's
 *   time, so the simulation is identical at any display rate (A0 requirement).
 * mode 'frame': the script is sampled once per display frame, as live keyboard input would be;
 *   used to measure frame-quantisation of real input.
 */
export class ReplayDriver {
  ticks = 0;
  frameT = 0;
  seg = -1;
  done = false;
  intent: Intent;
  note = '';
  readonly duration: number;
  constructor(public sim: YardSim, public replay: Replay, public mode: 'tick' | 'frame' = 'tick') {
    sim.teleport(replay.start.pos, replay.start.yaw);
    sim.yard.world.step();
    this.duration = replayDuration(replay);
    this.intent = sampleReplay(replay, 0).intent;
  }
  get t() {
    return this.mode === 'tick' ? this.ticks * DT : this.frameT;
  }
  private sample(time: number) {
    const s = sampleReplay(this.replay, time + 1e-9);
    if (s.seg !== this.seg) {
      this.seg = s.seg;
      const seg = this.replay.segs[s.seg];
      if (seg?.teleport) {
        this.sim.teleport(seg.teleport.pos, seg.teleport.yaw);
        this.sim.yard.world.step();
      }
      const label = seg?.note ?? (seg?.teleport ? this.replay.segs[s.seg + 1]?.note : undefined);
      if (label) this.note = label;
    }
    this.intent = s.intent;
    this.done = s.done;
    return s.intent;
  }
  frame(dt: number, onTick?: (t: MotorTelemetry) => void): number {
    if (this.sim.paused) return 0;
    if (this.mode === 'frame') {
      const it = this.sample(this.frameT);
      const n = this.sim.frame(dt, it, onTick);
      this.frameT += dt;
      return n;
    }
    const n = this.sim.stepper.advance(dt);
    for (let i = 0; i < n; i++) {
      const t = this.sim.tick(this.sample(this.ticks * DT));
      this.ticks++;
      onTick?.(t);
    }
    return n;
  }
}
