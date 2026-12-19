import type { Gait, Intent } from './intent';

export type Action = 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'walkToggle' | 'jump' | 'stance' | 'interact' | 'precisionToggle' | 'strike';

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  walkToggle: 'KeyQ',
  jump: 'Space',
  stance: 'ControlLeft', // tap: crouch · hold: prone · while running: slide · on walls/ladders: let go
  interact: 'KeyE',
  precisionToggle: 'KeyV',
  strike: 'KeyF', // strike with the staff (combat)
};

export interface InputSettings {
  keys: Record<Action, string>;
  crouchMode: 'toggle' | 'hold';
  mouseSensitivity: number;
  invertY: boolean;
}

const STORE = 'doa.input.v2'; // v2: one stance key (Left Ctrl) replaces C / Z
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
  private stanceDownAt = -1;
  private stanceSlid = false;
  private lastSpaceAt = -1;
  slideSeq = 0;
  dodgeSeq = 0;
  parrySeq = 0;
  strikeSeq = 0;
  /** true while the keyboard is locked (fullscreen) so Ctrl+W etc. cannot close the tab */
  keyboardLocked = false;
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
        this.lockKeyboard();
        return;
      }
      if (e.button === 2) this.rmb = true;
      if (e.button === 0) this.parrySeq++;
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

  /** Fullscreen + Keyboard Lock (Chrome/Edge): the only way a page can keep Ctrl+W / Ctrl+T from closing the tab. */
  lockKeyboard() {
    const nav = navigator as Navigator & { keyboard?: { lock?: (keys?: string[]) => Promise<void> } };
    const go = async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
        await nav.keyboard?.lock?.();
        this.keyboardLocked = !!document.fullscreenElement && !!nav.keyboard?.lock;
      } catch {
        this.keyboardLocked = false;
      }
    };
    void go();
    document.addEventListener('fullscreenchange', () => (this.keyboardLocked = !!document.fullscreenElement && this.keyboardLocked), { once: true });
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
    // Ctrl + game keys: stop the browser shortcuts that can be stopped (select all, save, bookmark, find…)
    if (e.ctrlKey && this.locked) e.preventDefault();
    const now = performance.now() / 1000;
    if (down && !e.repeat) {
      if (e.code === k.stance) {
        this.stanceDownAt = now;
        this.stanceSlid = false;
        if (this.held.has(k.sprint) && this.held.has(k.forward)) {
          // running + stance: one slide; keep holding to end it flat on the stomach
          this.slideSeq++;
          this.stanceSlid = true;
          this.crouchOn = true;
          this.crawlOn = false;
        }
      }
      if (e.code === k.jump) {
        const moving = [k.forward, k.back, k.left, k.right].some((c) => this.held.has(c));
        if (moving && this.lastSpaceAt > 0 && now - this.lastSpaceAt < 0.28) {
          this.dodgeSeq++; // double-tap Space with a direction: dodge roll that way
          this.lastSpaceAt = -1;
        } else this.lastSpaceAt = now;
      }
      if (e.code === k.strike) this.strikeSeq++;
      if (e.code === k.walkToggle) this.walkOn = !this.walkOn;
      if (e.code === k.precisionToggle) this.precisionLatched = !this.precisionLatched;
    }
    if (!down && e.code === k.stance && this.stanceDownAt >= 0) {
      const held = now - this.stanceDownAt;
      this.stanceDownAt = -1;
      if (held < 0.35 && !this.stanceSlid) {
        // tap: stand ↔ crouch; from prone rise to a crouch
        if (this.crawlOn) {
          this.crawlOn = false;
          this.crouchOn = true;
        } else this.crouchOn = !this.crouchOn;
      }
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
    // hold the stance key 0.35 s: drop flat (prone)
    if (this.stanceDownAt >= 0 && performance.now() / 1000 - this.stanceDownAt >= 0.35 && !this.crawlOn) {
      this.crawlOn = true;
      this.crouchOn = true;
    }
    const crouch = this.settings.crouchMode === 'toggle' ? this.crouchOn : h('stance');
    return {
      moveX,
      moveZ,
      gait,
      jump: h('jump'),
      crouch: crouch || this.crawlOn,
      crawl: this.crawlOn,
      slideSeq: this.slideSeq,
      dodgeSeq: this.dodgeSeq,
      parrySeq: this.parrySeq,
      strikeSeq: this.strikeSeq,
      precision: this.rmb || this.precisionLatched,
      interact: h('interact'),
      camYaw: this.camYaw,
      camPitch: this.camPitch,
    };
  }
}
