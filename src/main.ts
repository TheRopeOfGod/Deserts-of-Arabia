import * as THREE from 'three';
import titleUrl from '../production/07_Inventory_UI/Title_Lockup.svg?url';
import turnaroundUrl from '../production/02_Characters/Messenger_Turnaround.png?url';
import { CameraRig } from './camera/cameraRig';
import { Atmosphere, loadGfx } from './ui/atmosphere';
import { SoundScape, type Surface } from './ui/audio';
import { CAMERA, DT } from './config/movement';
import { LiveInput, loadSettings, saveSettings, DEFAULT_KEYS, type Action } from './input/liveInput';
import { neutralIntent, type Intent } from './input/intent';
import { queryLedge, type LedgeResult } from './traversal/ledgeQuery';
import { MAP } from './simulation/reedbank'; // must run before the world is built: ?map=reedbank swaps the yard for the village
import { SPAWN } from './simulation/course';
import { initPhysics, QUERY_WORLD } from './simulation/world';
import { YardSim } from './simulation/yardSim';
import { ReplayDriver } from './simulation/replayDriver';
import { REPLAYS, replayById } from './simulation/replays';
import { YardScene, textSprite } from './ui/scene';
import { Mannequin } from './ui/mannequin';
import { SamiAvatar } from './ui/samiAvatar';
import './ui/style.css';
import './ui/game.css';
import { Game } from './game/game';
import { newGame } from './game/state';
import { GameView } from './ui/gameView';
import { Hud } from './ui/hud';

const params = new URLSearchParams(location.search);
const CAPTURE = params.get('capture') === '1';
let camOverride: { eye: [number, number, number]; at: [number, number, number] } | null = null;
const FPS_CAP = Number(params.get('fps') ?? 0);
let view: 'follow' | 'side' = params.get('view') === 'side' ? 'side' : 'follow';
// the developer overlay: on in the test yard, off in the game (F3 toggles)
let overlayOn = params.has('overlay') ? params.get('overlay') !== '0' : MAP !== 'reedbank';
// collision boxes: a debug view, on by default only in the movement test yard (F1 toggles; ?collision=1/0 forces)
let collisionOn = params.has('collision') ? params.get('collision') !== '0' : MAP !== 'reedbank';
type Body = 'sami' | 'mannequin' | 'capsule';
const BODIES: Body[] = ['sami', 'mannequin', 'capsule'];
let body: Body = (BODIES as string[]).includes(params.get('body') ?? '') ? (params.get('body') as Body) : 'sami';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

async function boot() {
  $('#title').setAttribute('src', titleUrl);
  $('#turnaround').setAttribute('src', turnaroundUrl);
  await initPhysics();

  const sim = new YardSim(SPAWN.pos, SPAWN.yaw);
  const ys = new YardScene(sim.yard);
  // the game (phases 3–6) runs in the village map
  const savedSettings = (() => {
    try {
      return JSON.parse(localStorage.getItem('doa.gameSettings') ?? 'null');
    } catch {
      return null;
    }
  })();
  const fresh = () => {
    const g = newGame();
    if (savedSettings) g.settings = { ...g.settings, ...savedSettings };
    return g;
  };
  const game = MAP === 'reedbank' ? new Game(sim, fresh()) : null;
  const gameView = game ? new GameView(game, ys.scene) : null;
  if (gameView) gameView.gateLeaf = ys.look?.group.getObjectByName('gate_leaf') ?? null;
  const hud = game ? new Hud(game) : null;
  const mtag = textSprite('DIAGNOSTIC MANNEQUIN', 'not Sami · placeholder until A1', '#ffd9a0');
  mtag.scale.multiplyScalar(0.27);
  const mannequin = new Mannequin(mtag);
  ys.scene.add(mannequin.group);
  const sami = new SamiAvatar();
  sami.boatMats = ys.boatMats;
  sami.onError = (e) => console.error('Sami model failed to load', e);
  {
    const R = sim.yard.R;
    sami.setSurfaceProbe((o, d, max) => {
      const hit = sim.yard.world.castRay(new R.Ray({ x: o.x, y: o.y, z: o.z }, { x: d.x, y: d.y, z: d.z }), max, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_WORLD, sim.motor.collider);
      return hit ? o.clone().addScaledVector(d, hit.timeOfImpact) : null;
    });
  }
  ys.scene.add(sami.group);
  const prevInterp = new THREE.Vector3();
  const canvas = $('#view') as unknown as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: CAPTURE });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  ys.attach(renderer);
  const camera = new THREE.PerspectiveCamera(CAMERA.vfovDeg, 16 / 9, 0.05, 200);
  const rig = new CameraRig(sim.yard, sim.motor.collider);
  // Side view for review clips: same sphere-cast spring arm, 5 m, perpendicular to the body heading.
  const sideRig = new CameraRig(sim.yard, sim.motor.collider, 5.0);

  // the living world gets the full atmosphere (sky, haze, dust, grade); the movement yard keeps its plain look
  const atmo = MAP !== 'yard' ? new Atmosphere(ys.scene, renderer, camera, loadGfx()) : null;
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    atmo?.setSize(w, h);
  };
  window.addEventListener('resize', resize);
  resize();

  // sound starts with the first gesture (browser rule); sound captions also play as sounds
  const sound = new SoundScape();
  const unlockSound = () => sound.unlock();
  window.addEventListener('pointerdown', unlockSound);
  window.addEventListener('keydown', unlockSound);
  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement)?.closest?.('#hud button, .panel button')) sound.click();
  });
  (window as any).__doaSound = sound;
  (window as any).__doaAtmo = atmo;
  const surfaceOf = (owner: string | null): Surface => {
    const o = owner ?? '';
    if (/plank|bridge|boat|pergola|cover|ladder|stool|table|deck/i.test(o)) return 'wood';
    if (/roof|floor|step|stair|wall|parapet|rock|stone|well|band|threshold|sill|bench/i.test(o)) return 'hard';
    return 'sand';
  };
  let waterProbeT = 0,
    waterDist = Infinity;
  if (game) {
    const say = game.caption.bind(game);
    game.caption = (text, kind = 'note', t = 4.5) => {
      if (kind !== 'speech') sound.fromCaption(text);
      say(text, kind, t);
    };
  }

  const settings = loadSettings();
  const input = new LiveInput(canvas, settings);
  let driver: ReplayDriver | null = null;
  let ledge: LedgeResult | null = null;
  let replayLoop = params.get('loop') === '1';

  input.onSuspend = (reason) => {
    if (driver) return; // replays run without pointer lock
    if (game && hud && !hud.title) {
      // in the game: an open panel keeps the world running (people walk on, the clock waits);
      // letting go of the mouse otherwise means pause
      if (!game.panel) game.openPanel('pause');
      return;
    }
    sim.suspend(reason);
  };
  input.onResume = () => {
    sim.resume();
    if (game?.panel === 'pause') game.closePanel();
  };
  if (!CAPTURE) sim.suspend('waiting for pointer lock');
  if (game && hud) {
    hud.title = !CAPTURE && !params.get('replay') && params.get('play') !== '1';
    const take = () => {
      hud.title = false;
      sim.resume();
      canvas.requestPointerLock?.();
    };
    hud.onNewGame = () => {
      game.load(fresh());
      hud.slot = `journey-${Date.now().toString(36)}`;
      game.caption('A fictional journey set in seventh-century Arabia and Mesopotamia.', 'note', 8);
      game.caption('Mira at the mat workshop has work for a courier. Talk to people (E).', 'note', 8);
      take();
    };
    hud.onLoad = async (slot) => {
      try {
        const st = await hud.store.load(slot);
        game.load(st);
        hud.slot = slot;
        take();
      } catch (e) {
        hud.titleMsg = `Could not load that journey: ${(e as Error).message}`;
      }
    };
    hud.onResume = () => canvas.requestPointerLock?.();
    hud.onQuitToTitle = () => {
      game.closePanel();
      hud.title = true;
      void hud.refreshSlots();
      document.exitPointerLock?.();
      sim.suspend('title');
    };
    game.onAutosave = () => void hud.save();
    if (!hud.title) sim.resume();
  }

  /** reload on another map, keeping the other URL options (optionally starting a replay there) */
  const gotoMap = (map: string, replay?: string) => {
    const q = new URLSearchParams(location.search);
    q.set('map', map);
    if (replay) q.set('replay', replay);
    else q.delete('replay');
    location.search = q.toString();
  };
  const startReplay = (id: string) => {
    const r = replayById(id);
    if (!r) return false;
    game?.setActive(false);
    if (hud) hud.title = false;
    if ((r.map ?? 'yard') !== MAP) {
      // each replay belongs to one map: the boat run on the empty test yard would just stand on the grid
      if (CAPTURE) return false;
      gotoMap(r.map ?? 'yard', id);
      return true;
    }
    driver = new ReplayDriver(sim, r);
    sim.paused = false;
    sim.stepper.acc = 0;
    rig.yaw = r.camYaw;
    rig.pitch = r.camPitch ?? 0.25;
    rig.arm = CAMERA.armLength;
    sel.value = id;
    return true;
  };
  const stopReplay = () => {
    driver = null;
    game?.setActive(true);
    if (!input.locked) sim.suspend('replay stopped');
  };

  // ── UI wiring ──
  const sel = $('#replay') as unknown as HTMLSelectElement;
  sel.innerHTML = `<option value="">— live input —</option>` + REPLAYS.map((r) => `<option value="${r.id}">${(r.map ?? 'yard') === MAP ? '' : (r.map === 'reedbank' ? '[village] ' : '[test yard] ')}${r.title}</option>`).join('');
  const mapline = $('#mapline');
  mapline.innerHTML = MAP === 'reedbank'
    ? `Reedbank village · phase 2 · <a href="#" id="mapswitch">open the movement test yard</a>`
    : `Movement test yard · ticket A0 · <b>test-only scene</b> · <a href="#" id="mapswitch">open Reedbank village</a>`;
  $('#mapswitch').onclick = (e) => {
    e.preventDefault();
    gotoMap(MAP === 'reedbank' ? 'yard' : 'reedbank');
  };
  sel.onchange = () => (sel.value ? startReplay(sel.value) : stopReplay());
  $('#loop').onclick = () => {
    replayLoop = !replayLoop;
    $('#loop').textContent = `loop: ${replayLoop ? 'on' : 'off'}`;
  };
  const renderBinds = () => {
    const box = $('#binds');
    box.innerHTML = '';
    (Object.keys(DEFAULT_KEYS) as Action[]).forEach((a) => {
      const b = document.createElement('button');
      b.textContent = `${a}: ${input.rebinding === a ? 'press a key…' : settings.keys[a]}`;
      b.onclick = () => {
        input.rebinding = a;
        renderBinds();
      };
      box.appendChild(b);
    });
    const cm = document.createElement('button');
    cm.textContent = `crouch mode: ${settings.crouchMode}`;
    cm.onclick = () => {
      settings.crouchMode = settings.crouchMode === 'toggle' ? 'hold' : 'toggle';
      input.crouchOn = false;
      saveSettings(settings);
      renderBinds();
    };
    const rs = document.createElement('button');
    rs.textContent = 'reset keys';
    rs.onclick = () => {
      settings.keys = { ...DEFAULT_KEYS };
      saveSettings(settings);
      renderBinds();
    };
    box.append(cm, rs);
  };
  input.onRebind = renderBinds;
  renderBinds();
  window.addEventListener('keydown', (e) => {
    if (input.rebinding) return;
    if (e.code === 'F1' || e.code === 'Backquote') {
      e.preventDefault();
      collisionOn = !collisionOn;
    }
    if (e.code === 'F2') {
      e.preventDefault();
      $('#settings').classList.toggle('open');
    }
    if (e.code === 'F3') {
      e.preventDefault();
      overlayOn = !overlayOn;
    }
    if (e.code === (game ? 'F6' : 'KeyM')) (e.preventDefault(), (body = BODIES[(BODIES.indexOf(body) + 1) % BODIES.length]));
    if (e.code === 'Digit1') view = 'follow';
    if (e.code === 'Digit2') view = 'side';
    if (e.code === 'KeyR' && !driver && !game) sim.teleport(SPAWN.pos, SPAWN.yaw);
  });

  // ── frame ──
  const interp = new THREE.Vector3();
  let fpsEMA = 60;
  let lastIntent: Intent = neutralIntent();
  let forced: Partial<Intent> | null = null; // capture helper: hold these intent fields

  function stepFrame(frameDt: number) {
    if (driver) {
      driver.frame(frameDt);
      lastIntent = driver.intent;
      rig.yaw = driver.intent.camYaw;
      rig.pitch = driver.intent.camPitch;
      if (driver.t >= driver.duration + 0.5) {
        if (replayLoop) startReplay(driver.replay.id);
      }
    } else {
      lastIntent = forced ? { ...input.sample(), ...forced } : input.sample();
      rig.yaw = input.camYaw;
      rig.pitch = input.camPitch;
      sim.frame(frameDt, lastIntent);
    }
    const m = sim.motor;
    const a = sim.paused ? 1 : sim.stepper.alpha;
    interp.set(m.prevSole.x + (m.sole.x - m.prevSole.x) * a, m.prevSole.y + (m.sole.y - m.prevSole.y) * a, m.prevSole.z + (m.sole.z - m.prevSole.z) * a);
    const yaw = m.prevYaw + Math.atan2(Math.sin(m.yaw - m.prevYaw), Math.cos(m.yaw - m.prevYaw)) * a;

    ys.player.position.copy(interp);
    ys.player.rotation.y = yaw;
    // Body display: mannequin (capsule shown as wireframe ghost when the collision overlay is on) or capsule.
    const showMannequin = body === 'mannequin';
    const showSami = body === 'sami' && sami.ready;
    mannequin.group.visible = showMannequin;
    sami.group.visible = showSami;
    const ghost = showMannequin || showSami;
    ys.player.visible = !ghost || collisionOn;
    (ys.capsuleStand.material as THREE.MeshStandardMaterial).opacity = ghost ? 0.18 : 0.9;
    (ys.capsuleStand.material as THREE.MeshStandardMaterial).depthWrite = !ghost;
    (ys.capsuleCrouch.material as THREE.MeshStandardMaterial).opacity = ghost ? 0.18 : 0.9;
    ys.player.getObjectByName('tag')!.visible = !ghost;
    if (m.t && showMannequin) mannequin.update(interp, yaw, m.t, Math.hypot(interp.x - prevInterp.x, interp.z - prevInterp.z));
    if (m.t && body === 'sami') {
      sami.group.position.copy(interp);
      sami.group.rotation.y = yaw;
      if (game) sami.staffOn = game.combat.active;
      sami.update(frameDt, m.t, yaw, lastIntent.precision);
    }
    prevInterp.copy(interp);
    if (m.t?.action === 'drop') (input.crouchOn = false), (input.crawlOn = false); // Ctrl used to let go should not leave a toggled crouch
    ys.capsuleStand.visible = !m.crouched;
    ys.capsuleCrouch.visible = m.crouched;
    ys.player.getObjectByName('tag')!.position.y = (m.crouched ? 1.16 : 1.72) + 0.28;
    ys.player.getObjectByName('nose')!.position.y = m.crouched ? 0.85 : 1.25;
    // boats: moored ones bob where they lie; the one Sami is in follows his interpolated pose
    const tt = performance.now() / 1000;
    sim.yard.boats.forEach((b, i) => {
      const mesh = ys.boatMeshes[i];
      if (!mesh) return;
      const mine = m.boat === b;
      const ph = i * 1.7;
      mesh.position.set(mine ? interp.x : b.x, (mine ? interp.y : -0.3) + Math.sin(tt * 1.3 + ph) * 0.015 - 0.02, mine ? interp.z : b.z);
      mesh.rotation.set(Math.sin(tt * 0.9 + ph) * 0.012, mine ? yaw : b.yaw, Math.sin(tt * 1.1 + ph) * 0.02, 'YXZ');
    });
    if (m.t?.state === 'boat' && sami.group.visible) sami.group.position.y += Math.sin(tt * 1.3) * 0.015;
    sim.yard.doors.forEach((d, i) => {
      ys.doorMeshes[i].position.set(...d.def.hinge);
      ys.doorMeshes[i].rotation.y = d.yaw;
    });

    const pose = rig.update(frameDt, interp, m.crouched, m.crawling);
    if (view === 'follow') {
      camera.position.set(...pose.eye);
      camera.lookAt(pose.pivot[0], pose.pivot[1], pose.pivot[2]);
    } else {
      sideRig.yaw = yaw + Math.PI / 2;
      sideRig.pitch = 0.12;
      const sp = sideRig.update(frameDt, interp, m.crouched, m.crawling);
      camera.position.set(...sp.eye);
      camera.lookAt(sp.pivot[0], sp.pivot[1] - 0.45, sp.pivot[2]);
    }
    if (camOverride) {
      camera.position.set(...camOverride.eye);
      camera.lookAt(...camOverride.at);
    }
    // Labels never block the view: hide any within 2.5 m of the camera.
    for (const l of ys.labelSprites) {
      l.visible = l.position.distanceTo(camera.position) > 2.5;
      const near = Math.hypot(l.position.x - interp.x, l.position.z - interp.z) < 2.4;
      (l.material as THREE.SpriteMaterial).opacity = near ? 0.25 : 1;
    }
    ys.sun.position.copy(interp).add(ys.sunOffset);
    ys.update(frameDt);
    ys.sun.target.position.copy(interp);

    // Debug overlay
    ys.debug.visible = collisionOn;
    if (collisionOn) {
      ys.updateDebugLines();
      const cl = ys.camCastLine.geometry.attributes.position as THREE.BufferAttribute;
      cl.setXYZ(0, ...pose.pivot);
      cl.setXYZ(1, ...pose.eye);
      cl.needsUpdate = true;
      const pl = ys.probeLine.geometry.attributes.position as THREE.BufferAttribute;
      const t = m.t;
      pl.setXYZ(0, interp.x, interp.y + 0.3, interp.z);
      if (t?.groundNormal) pl.setXYZ(1, interp.x + t.groundNormal[0] * 0.8, interp.y + t.groundNormal[1] * 0.8, interp.z + t.groundNormal[2] * 0.8);
      else pl.setXYZ(1, interp.x, interp.y - 0.3, interp.z);
      pl.needsUpdate = true;
    }
    ledge = m.t ? queryLedge(sim.yard, m.t.sole, m.yaw, m.collider) : null;
    ys.ledgeMarkers.forEach((mk, i) => {
      const p = i < 2 ? ledge?.hands?.[i] : ledge?.lip;
      mk.visible = !!(ledge?.ok && p);
      if (p) mk.position.set(...p);
    });

    if (game && gameView && hud) {
      // panels need the mouse: let go of pointer lock while one is open
      if (game.panel && input.locked) document.exitPointerLock?.();
      gameView.ridden = m.ride ? { pos: interp.clone(), yaw } : null;
      gameView.update(frameDt, camera, ys.sun, ys.sunOffset, renderer, interp);
      ys.sun.position.copy(interp).add(ys.sunOffset);
      hud.update(rig.yaw);
    }
    {
      const t = m.t;
      waterProbeT -= frameDt;
      if (waterProbeT <= 0) {
        // nearest open water: distance to the water volumes' footprints, a few times a second
        waterProbeT = 0.3;
        waterDist = Infinity;
        for (const w of sim.yard.water) {
          const dx = Math.max(w.min[0] - interp.x, 0, interp.x - w.max[0]);
          const dz = Math.max(w.min[2] - interp.z, 0, interp.z - w.max[2]);
          waterDist = Math.min(waterDist, Math.hypot(dx, dz));
        }
      }
      const camp = game?.g.world.camp;
      const inVillage = interp.x > 0 && interp.x < 100 && interp.z > 8 && interp.z < 80;
      const inUpland = interp.x > 462 && interp.x < 560 && interp.z > 26 && interp.z < 96;
      sound.update(frameDt, {
        x: interp.x,
        y: interp.y,
        z: interp.z,
        state: t?.state ?? 'ground',
        speed: t?.actualSpeed ?? 0,
        grounded: !!t?.grounded,
        landed: !!t?.landedThisTick,
        landingSpeed: t?.landingSpeed ?? 0,
        jumped: !!t?.jumpedThisTick,
        wadeDepth: t?.wadeDepth ?? 0,
        surface: surfaceOf(t?.groundOwner ?? null),
        crawling: !!t?.crawling,
        ride: m.ride ? { gait: m.ride.gait, speed: Math.abs(m.ride.speed) } : null,
        boatSpeed: (m as any).boatSpeed ?? 0,
        dust: game ? game.travel.dust : 0,
        daylight: gameView ? gameView.dayLight : 1,
        water: waterDist,
        open: inVillage || inUpland ? 0.35 : 1,
        fire: camp && camp.fire > 0 ? Math.hypot(camp.pos[0] - interp.x, camp.pos[2] - interp.z) : Infinity,
        paused: sim.paused || !!game?.panel,
      });
    }
    if (game)
      for (const e of game.combat.drain()) {
        if (e === 'strike' || e === 'swing') sound.whoosh(e === 'strike' ? 0.8 : 1.1);
        else if (e === 'clang') sound.clang();
        else if (e === 'hurt') {
          sound.hit();
          sound.grunt(true);
          document.body.classList.remove('hurt');
          void document.body.offsetWidth;
          document.body.classList.add('hurt');
        } else if (e === 'hit') {
          sound.hit();
          sound.grunt(false);
        } else if (e === 'block') sound.step('wood', 1.6);
        else if (e === 'miss') sound.whoosh(0.5);
      }
    if (atmo) {
      if (ys.scene.background) ys.scene.background = null; // the sky mesh replaces the photo backdrop
      const sd = gameView ? gameView.skySun : new THREE.Vector3().copy(ys.sunOffset).normalize();
      atmo.update(frameDt, sd, gameView ? gameView.dayLight : 1, game ? game.travel.dust : 0);
      atmo.render();
    } else renderer.render(ys.scene, camera);
    if (overlayOn) drawOverlay(pose);
    $('#hud').style.display = overlayOn ? '' : 'none';
    $('#paused').style.display = !CAPTURE && !driver && (game ? !hud!.title && !game.panel && !input.locked : sim.paused) ? '' : 'none';
  }

  const hint = (t: NonNullable<typeof sim.motor.t>) => {
    if (t.state === 'boat') {
      const b = sim.motor.boat!;
      return `rowing ${b.def.owner}'s ${b.def.kind} (not yours) · W stroke · S back-paddle · A/D turn · Shift hard strokes · E step ashore`;
    }
    const near = (t.state === 'ground' || t.state === 'swim') && sim.boatInReach();
    if (near) return `E: take ${near.def.owner}'s ${near.def.kind} — it isn't yours`;
    if (t.state === 'hang') return 'Space or hold W: climb up · Ctrl: let go';
    if (t.state === 'ladder') return 'W / S: climb · Ctrl: let go';
    if (t.state === 'wallclimb') return 'W/S up/down · A/D sideways (round corners) · Space: leap up / catch a lip / pull up · Space+A/D: leap sideways · Space+S: jump to the wall behind · Ctrl let go';
    if (t.state === 'swim') return 'swimming · W/A/S/D paddle · Shift faster · tap Ctrl: dive · swim into the edge to climb out';
    if (t.state === 'underwater') return `underwater · W goes where you look · Space up · tap Ctrl: surface · breath ${Math.round((t.breath ?? 1) * 100)}%`;
    if (t.sliding) return 'sliding · keep holding Ctrl to end flat on your stomach';
    if (t.dodging) return 'dodge roll';
    if (t.crawling) return 'prone · W crawl · tap Ctrl to rise to a crouch (only where there is room)';
    if (input.locked && !input.keyboardLocked) return '⚠ not fullscreen: Ctrl+W would close the tab — click the game to go fullscreen';
    if (t.state === 'ground' && ledge?.ok) return 'Space or Shift+W: climb onto this edge';
    if (t.state === 'ground' && ledge && /reach/.test(ledge.reason)) return 'too high to reach from standing: jump at it';
    return 'hold Shift+W into any wall, ladder, edge or rail to climb it';
  };
  const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? '—' : n.toFixed(d));
  function drawOverlay(pose: ReturnType<CameraRig['update']>) {
    const t = sim.motor.t;
    if (!t) return;
    const lines = [
      `<b>${driver ? `REPLAY ${driver.replay.id}` : 'LIVE INPUT'}</b> ${driver ? `t=${fmt(driver.t)}/${fmt(driver.duration)} s ${driver.note ? '· ' + driver.note : ''}` : ''}`,
      `tick ${t.tick} · physics 60 Hz fixed · display ${fmt(fpsEMA, 0)} fps${FPS_CAP ? ` (cap ${FPS_CAP})` : ''} · catch-up ${sim.stepper.lastTicks}`,
      `state <b>${t.state}</b>${t.crawling ? ' · CRAWL 0.72 m' : t.crouched ? ' · CROUCH 1.16 m' : ' · stand 1.72 m'}${t.standBlocked ? ' · <span class="warn">stand blocked by ceiling</span>' : ''}${t.wading ? ` · wading ${fmt(t.wadeDepth)} m` : ''}`,
      `speed actual <b>${fmt(t.actualSpeed)}</b> m/s · commanded ${fmt(t.commandedSpeed)} · gait ${lastIntent.gait}${lastIntent.precision ? ' · precision' : ''}`,
      `sole (${t.sole.map((v) => fmt(v, 3)).join(', ')}) · vy ${fmt(t.vel[1])}`,
      `ground ${t.grounded ? 'yes' : 'no'} · normal ${t.groundNormal ? t.groundNormal.map((v) => fmt(v)).join(',') : '—'} · ${fmt(t.groundAngleDeg, 1)}° · owner ${t.groundOwner ?? '—'}`,
      `contacts ${t.collisions.join(', ') || '—'}`,
      `camera arm ${fmt(pose.arm)} / ${CAMERA.armLength} m${pose.hit ? ` · cast hit ${pose.hit}` : ''}${pose.pivotClamped ? ' · pivot clamped' : ''}`,
      `ledge query: ${ledge ? (ledge.ok ? `<span class="ok">eligible ${ledge.anchorId} @ ${fmt(ledge.heightAboveSole)} m</span>` : ledge.reason) : '—'}`,
      `traversal: ${t.action ? `<b>${t.action}</b>${t.anchorId ? ' @ ' + t.anchorId : ''} ${t.actionT ? fmt(t.actionT * 100, 0) + '%' : ''}` : '—'} · <span class="warn">provisional paths (no authored curves)</span> · last: ${sim.traversal.lastEvent || '—'}`,
      `hint: ${hint(t)}`,
      `clip / phase: ${body === 'sami' ? (sami.ready ? `<b>${sami.current}</b> × ${fmt(sami.rate)} <span class="warn">(CMU mocap retarget, review)</span>` : 'loading Sami…') : body === 'mannequin' ? `<span class="warn">procedural diagnostic gait, phase ${fmt((mannequin.phase / (2 * Math.PI)) * 100, 0)}%</span>` : '—'}`,
      `planted-foot drift: ${body === 'mannequin' ? fmt(mannequin.footDrift, 3) + ' m (procedural mannequin)' : 'measured offline per clip (clips.json)'}`,
      `jumps ${t.jumps} · view ${view} · body ${body} (M) · collision overlay ${collisionOn ? 'on' : 'off'}`,
    ];
    $('#stats').innerHTML = lines.join('<br>');
  }

  // ── loops ──
  let last = performance.now();
  let lastRender = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if (FPS_CAP && now - lastRender < 1000 / FPS_CAP - 0.5) return;
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    lastRender = now;
    if (dt > 0) fpsEMA += (1 / dt - fpsEMA) * 0.05;
    stepFrame(dt);
  };

  const autostart = params.get('replay');
  if (autostart) startReplay(autostart);

  // Capture/test API (read-only telemetry + deterministic stepping).
  (window as any).__doa = {
    game,
    gameView,
    hud,
    viewReady: () => !gameView || gameView.ready,
    ready: true,
    replays: REPLAYS.map((r) => ({ id: r.id, title: r.title, duration: r.segs.reduce((a, s) => a + s.dur, 0) })),
    startReplay,
    stepFrame: (dt: number) => stepFrame(dt),
    /** capture helper: put Sami at a spot and aim the live camera (yaw/pitch, radians) */
    pose: (pos: [number, number, number], yaw: number, camYaw: number, camPitch: number) => {
      if (sim.motor.boat) sim.motor.exitBoat({ x: pos[0], y: pos[1], z: pos[2] });
      sim.teleport(pos, yaw);
      input.camYaw = camYaw;
      input.camPitch = camPitch;
    },
    /** capture helper: put Sami in boat i at (x, z), gliding at `speed` m/s */
    boat: (i: number, x: number, z: number, yaw: number, speed: number, camYaw: number, camPitch: number) => {
      const b = sim.yard.boats[i];
      if (sim.motor.boat) sim.motor.exitBoat({ x, y: 0, z });
      b.x = x;
      b.z = z;
      b.yaw = yaw;
      sim.motor.enterBoat(b, sim.motor.waterSurface({ x, y: -0.5, z }) ?? -0.3);
      (sim.motor as any).boatSpeed = speed;
      input.camYaw = camYaw;
      input.camPitch = camPitch;
    },
    force: (f: Partial<Intent> | null) => (forced = f),
    /** capture helper: fixed camera (eye, look-at), or null for the normal follow camera */
    camera: (eye: [number, number, number] | null, at?: [number, number, number]) => (camOverride = eye && at ? { eye, at } : null),
    npcs: () => game?.people.list.map((n) => ({ id: n.def.id, x: n.x, y: n.y, z: n.z, yaw: n.yaw, clip: n.clip })) ?? [],
    setView: (v: 'follow' | 'side') => (view = v),
    setCollision: (on: boolean) => (collisionOn = on),
    setOverlay: (on: boolean) => (overlayOn = on),
    setBody: (b: Body) => (body = b),
    sami: () => ({ ready: sami.ready, clip: sami.current, rate: sami.rate, clips: sami.clipNames }),
    telemetry: () => ({ ...sim.motor.t, paused: sim.paused, replay: driver ? { id: driver.replay.id, t: driver.t, duration: driver.duration } : null }),
    suspend: (r: string) => sim.suspend(r),
    resume: () => sim.resume(),
    simulateLongFrame: (s: number) => stepFrame(s),
    renderInfo: () => ({ ...renderer.info.render, gl: (renderer.getContext().getParameter(renderer.getContext().VERSION) as string) }),
  };
  if (!CAPTURE) requestAnimationFrame(loop);
  else stepFrame(DT);
}

boot().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<pre class="fatal">${String(e)}</pre>`);
});
