import RAPIER from '@dimforge/rapier3d-compat';
await RAPIER.init();
function run(riser:number, tread:number, minW:number, speed:number) {
  const w = new RAPIER.World({x:0,y:0,z:0});
  w.createCollider(RAPIER.ColliderDesc.cuboid(45,0.5,45).setTranslation(10,-0.5,0));
  // 4-step stair
  for (let i=0;i<4;i++){ const x0=3+i*tread; const top=(i+1)*riser; w.createCollider(RAPIER.ColliderDesc.cuboid((8-x0)/2, top/2, 1.2).setTranslation((x0+8)/2, top/2, 0)); }
  const b = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(1.8,0.015,0));
  const c = w.createCollider(RAPIER.ColliderDesc.capsule(0.58,0.28).setTranslation(0,0.86,0), b);
  const k = w.createCharacterController(0.015);
  k.setUp({x:0,y:1,z:0}); k.setMaxSlopeClimbAngle(43*Math.PI/180); k.setMinSlopeSlideAngle(48*Math.PI/180);
  k.enableAutostep(0.28,minW,false); k.enableSnapToGround(0.3);
  w.step();
  let p={x:1.8,y:0.015,z:0}; let vy=0;
  for (let i=0;i<240;i++){ const g = k.computedGrounded(); vy = g? 0 : vy-17/60; k.computeColliderMovement(c,{x:speed/60,y:g?0:vy/60,z:0}); const m=k.computedMovement(); p={x:p.x+m.x,y:p.y+m.y,z:p.z+m.z}; b.setNextKinematicTranslation(p); w.step(); }
  return `end y=${p.y.toFixed(3)} (top ${(4*riser).toFixed(2)}) x=${p.x.toFixed(2)}`;
}
for (const riser of [0.18,0.28]) for (const tread of [0.08,0.12,0.15,0.18,0.20]) for (const minW of [0.1,0.12]) for (const sp of [1.45])
  console.log(`riser=${riser} tread=${tread} minW=${minW} v=${sp}`, run(riser,tread,minW,sp));
