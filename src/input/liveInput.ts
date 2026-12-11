import type { Gait, Intent } from './intent';

export type Action = 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'walkToggle' | 'jump' | 'crouch' | 'crawl' | 'interact' | 'precisionToggle';

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  walkToggle: 'KeyQ',
  jump: 'Space',
  crouch: 'KeyC',
  crawl: 'KeyZ',
  interact: 'KeyE',
  precisionToggle: 'KeyV',
};

export interface InputSettings {
  keys: Record<Action, string>;
  crouchMode: 'toggle' | 'hold';
  mouseSensitivity: number;
  invertY: boolean;
}

const STORE = 'doa.input.v1';
export function loadSettings(): InputSettings {
  const base: InputSettings = { keys: { ...DEFAULT_KEYS }, crouchMode: 'toggle', mouseSensitivity: 0.0022, invertY: false };
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      const s = JSON.parse(raw);
      return { ...base, ...s, keys: { ...base.keys, ...(s.keys ?? {}) } };
    }
  } catch {
    /* storage unavailable: defaults */
  }
  return base;
}
export function saveSettings(s: InputSettings) {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/**
 * Samples keyboard + mouse into camera-relative intent. Pointer unlock or window blur
 * clears every held action (runtime contract 1); the caller pauses the simulation.
 */
export class LiveInput {
  held = new Set<string>();
  rmb = false;
  crouchOn = false;
  crawlOn = false;
  walkOn = false;
  precisionLatched = false;
  camYaw = Math.PI / 2;
  camPitch = 0.25;
  locked = false;
  rebinding: Action | null = null;
  onRebind?: () => void;
  onSuspend?: (reason: string) => void;
  onResume?: () => void;

  constructor(public el: HTMLElement, public settings: InputSettings) {
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.clear('blur'));
    document.addEventListener('visibilitychange', () => document.hidden && this.clear('hidden'));
    el.addEventListener('mousedown', (e) => {
      if (!this.locked) {
        el.requestPointerLock?.();
        return;
      }
      if (e.button === 2) this.rmb = true;
    });
    window.addEventListener('mouseup', (e) => e.button === 2 && (this.rmb = false));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (this.locked) this.onResume?.();
      else this.clear('pointer-unlock');
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      const k = this.settings.mouseSensitivity;
      this.camYaw -= e.movementX * k;
      this.camPitch += e.movementY * k * (this.settings.invertY ? -1 : 1);
      this.camPitch = Math.max(-0.5, Math.min(1.2, this.camPitch));
    });
  }

  clear(reason: string) {
    this.held.clear();
    this.rmb = false;
    this.onSuspend?.(reason);
  }

  private key(e: KeyboardEvent, down: boolean) {
    if (this.rebinding && down) {
      e.preventDefault();
      if (e.code !== 'Escape') this.settings.keys[this.rebinding] = e.code;
      this.rebinding = null;
      saveSettings(this.settings);
      this.onRebind?.();
      return;
    }
    const k = this.settings.keys;
    if ([k.jump, 'Tab'].includes(e.code)) e.preventDefault();
    if (down && !e.repeat) {
      if (e.code === k.crouch && this.settings.crouchMode === 'toggle') this.crouchOn = !this.crouchOn;
      if (e.code === (k.crawl ?? 'KeyZ')) this.crawlOn = !this.crawlOn;
      if (e.code === k.crouch) this.crawlOn = false; // C from a crawl rises to a crouch
      if (e.code === k.walkToggle) this.walkOn = !this.walkOn;
      if (e.code === k.precisionToggle) this.precisionLatched = !this.precisionLatched;
    }
    if (down) this.held.add(e.code);
    else this.held.delete(e.code);
  }

  sample(): Intent {
    const k = this.settings.keys;
    const h = (a: Action) => this.held.has(k[a]);
    const moveZ = (h('forward') ? 1 : 0) - (h('back') ? 1 : 0);
    const moveX = (h('right') ? 1 : 0) - (h('left') ? 1 : 0);
    const gait: Gait = h('sprint') ? 'sprint' : this.walkOn ? 'walk' : 'jog';
    const crouch = this.settings.crouchMode === 'toggle' ? this.crouchOn : h('crouch');
    return {
      moveX,
      moveZ,
      gait,
      jump: h('jump'),
      crouch: crouch || this.crawlOn,
      crawl: this.crawlOn,
      precision: this.rmb || this.precisionLatched,
      interact: h('interact'),
      camYaw: this.camYaw,
      camPitch: this.camPitch,
    };
  }
}
