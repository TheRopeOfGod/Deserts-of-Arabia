import { ASSUMPTIONS, CAPSULE, LEDGE } from '../config/movement';
import { ledges, type LedgeAnchor, type Vec3 } from '../simulation/course';
import { QUERY_WORLD, type YardWorld } from '../simulation/world';

export interface LedgeResult {
  ok: boolean;
  reason: string;
  anchorId?: string;
  owner?: string | null;
  lip?: Vec3;
  heightAboveSole?: number;
  facingErrDeg?: number;
  hands?: [Vec3, Vec3];
  sweepHit?: Vec3;
}

function distToSegment(p: Vec3, a: Vec3, b: Vec3) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
}

/**
 * Ledge detection query (A3 groundwork; no climbing motion is performed here).
 * Implements the detection order in Controller_and_Climbing.md:
 *   chest-height forward sweep (0.50 m beyond capsule) → facing ≤ 35°
 *   → downward cast onto the top → height 1.25–2.05 m above current soles
 *   → two supported hand contacts → clearance behind the lip
 *   → match an authored anchor within 3 cm with the same collision owner.
 */
export function queryLedge(y: YardWorld, sole: Vec3, yaw: number, exclude?: import('@dimforge/rapier3d-compat').Collider): LedgeResult {
  const R = y.R;
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  const ball = new R.Ball(0.12);
  const sweepLen = CAPSULE.radius + LEDGE.sweepBeyondCapsule;
  const flags = R.QueryFilterFlags.EXCLUDE_SENSORS;

  // 1) forward sweep at chest height (also probe a higher band so tall lips are seen on a jump)
  let face: { p: Vec3; n: Vec3; owner: string | null } | null = null;
  for (const h of [ASSUMPTIONS.chestHeight, LEDGE.reachMax - 0.15]) {
    const o = { x: sole[0], y: sole[1] + h, z: sole[2] };
    const hit = y.world.castShape(o, { x: 0, y: 0, z: 0, w: 1 }, fwd, ball, 0, sweepLen, true, flags, QUERY_WORLD, exclude);
    if (hit) {
      face = {
        p: [hit.witness1.x, hit.witness1.y, hit.witness1.z],
        n: [hit.normal1.x, hit.normal1.y, hit.normal1.z],
        owner: y.owners.get(hit.collider.handle) ?? null,
      };
      break;
    }
  }
  if (!face) return { ok: false, reason: 'no wall within sweep' };
  const sweepHit = face.p;
  // World.castShape: normal1 is the outward normal of the hit collider, in world space.
  const wn = { x: face.n[0], z: face.n[2] };
  const wl = Math.hypot(wn.x, wn.z);
  if (wl < 0.5) return { ok: false, reason: 'swept surface not a wall', sweepHit };
  wn.x /= wl;
  wn.z /= wl;
  const facingErr = Math.acos(Math.max(-1, Math.min(1, -(wn.x * fwd.x + wn.z * fwd.z))));
  const facingErrDeg = (facingErr * 180) / Math.PI;
  if (facingErr > LEDGE.facingMax) return { ok: false, reason: `facing ${facingErrDeg.toFixed(0)}° > 35°`, facingErrDeg, sweepHit };

  // 2) downward cast onto the top, 0.10 m in from the face
  const into = { x: -wn.x, z: -wn.z };
  const topProbe = (px: number, pz: number) => {
    const from = { x: px + into.x * 0.1, y: sole[1] + LEDGE.reachMax + 0.6, z: pz + into.z * 0.1 };
    const h = y.world.castRayAndGetNormal(new R.Ray(from, { x: 0, y: -1, z: 0 }), LEDGE.reachMax + 0.6, true, flags, QUERY_WORLD, exclude);
    return h ? { y: from.y - h.timeOfImpact, ny: h.normal.y, owner: y.owners.get(h.collider.handle) ?? null, startInside: h.timeOfImpact === 0 } : null;
  };
  const top = topProbe(face.p[0], face.p[2]);
  if (!top) return { ok: false, reason: 'no top surface', facingErrDeg, sweepHit };
  if (top.startInside) return { ok: false, reason: 'top above reach (probe started inside)', facingErrDeg, sweepHit };
  const height = top.y - sole[1];
  if (top.ny < Math.cos((25 * Math.PI) / 180)) return { ok: false, reason: 'top not level enough', facingErrDeg, sweepHit, heightAboveSole: height };
  if (height < LEDGE.reachMin) return { ok: false, reason: `lip ${height.toFixed(2)} m < 1.25 m`, facingErrDeg, sweepHit, heightAboveSole: height };
  if (height > LEDGE.reachMax) return { ok: false, reason: `lip ${height.toFixed(2)} m > 2.05 m reach`, facingErrDeg, sweepHit, heightAboveSole: height };

  // 3) two hand contacts, ±half separation along the wall tangent
  const tan = { x: -wn.z, z: wn.x };
  const hs = ASSUMPTIONS.handSeparation / 2;
  const hands: Vec3[] = [];
  for (const s of [-1, 1]) {
    const hp = topProbe(face.p[0] + tan.x * hs * s, face.p[2] + tan.z * hs * s);
    if (!hp || hp.startInside || Math.abs(hp.y - top.y) > LEDGE.anchorMatchTol || hp.owner !== top.owner)
      return { ok: false, reason: 'hand contact unsupported', facingErrDeg, sweepHit, heightAboveSole: height };
    hands.push([face.p[0] + tan.x * hs * s, hp.y, face.p[2] + tan.z * hs * s]);
  }

  // 4) clearance behind the lip for a crouched body
  let blocked: string | null = null;
  const cpos = { x: face.p[0] + into.x * (CAPSULE.radius + 0.12), y: top.y + CAPSULE.skin + 0.01 + CAPSULE.crouchCenterAboveSole, z: face.p[2] + into.z * (CAPSULE.radius + 0.12) };
  y.world.intersectionsWithShape(cpos, { x: 0, y: 0, z: 0, w: 1 }, new R.Capsule(CAPSULE.crouchHalfSegment, CAPSULE.radius), (c) => {
    blocked = y.owners.get(c.handle) ?? 'unknown';
    return false;
  }, flags, QUERY_WORLD, exclude);
  if (blocked) return { ok: false, reason: `no clearance behind lip (${blocked})`, facingErrDeg, sweepHit, heightAboveSole: height, owner: top.owner };

  // 5) match authored anchor (owner + within 3 cm)
  const lip: Vec3 = [face.p[0], top.y, face.p[2]];
  let best: LedgeAnchor | null = null;
  let bestD = Infinity;
  for (const a of ledges) {
    if (a.owner !== top.owner) continue;
    const d = distToSegment(lip, a.a, a.b);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  if (!best || bestD > LEDGE.anchorMatchTol + 0.12)
    return { ok: false, reason: 'no authored anchor on this lip', facingErrDeg, sweepHit, heightAboveSole: height, owner: top.owner };
  // The sweep witness sits on the face (no vertical extent), so compare plan distance and top height separately.
  const planD = distToSegment([lip[0], best.a[1], lip[2]], best.a, best.b);
  const vD = Math.abs(top.y - best.a[1]);
  if (planD > LEDGE.anchorMatchTol || vD > LEDGE.anchorMatchTol)
    return { ok: false, reason: `lip mismatch ${(Math.max(planD, vD) * 100).toFixed(1)} cm > 3 cm`, facingErrDeg, sweepHit, heightAboveSole: height, owner: top.owner };

  return { ok: true, reason: 'eligible', anchorId: best.id, owner: top.owner, lip, heightAboveSole: height, facingErrDeg, hands: hands as [Vec3, Vec3], sweepHit };
}
