// Action intent sampled per frame and consumed by every fixed tick of that frame.
// Movement is camera-relative: camYaw is part of the intent so replays are exact.

export type Gait = 'walk' | 'jog' | 'sprint';

export interface Intent {
  /** x = strafe right, z = forward, each in [-1, 1] */
  moveX: number;
  moveZ: number;
  gait: Gait;
  jump: boolean; // held state; the motor detects the press edge
  crouch: boolean; // desired crouch state (toggle/hold resolved by the input layer)
  crawl?: boolean; // desired prone state (stance key held); overrides crouch
  /** One-shot actions as sequence numbers: the motor fires when the number changes (safe across ticks of one frame). */
  slideSeq?: number; // stance key pressed while running
  dodgeSeq?: number; // Space double-tapped with a direction held
  parrySeq?: number; // left mouse button
  strikeSeq?: number; // F: strike with the staff (combat)
  precision: boolean; // hold RMB: face camera focus, back/strafe speeds
  interact: boolean; // held state; edge = interact
  camYaw: number;
  camPitch: number;
}

export const neutralIntent = (camYaw = 0, camPitch = 0.25): Intent => ({
  moveX: 0,
  moveZ: 0,
  gait: 'jog',
  jump: false,
  crouch: false,
  crawl: false,
  precision: false,
  interact: false,
  camYaw,
  camPitch,
});
