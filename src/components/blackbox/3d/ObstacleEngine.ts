import * as THREE from "three";
import { type DamageConfig } from "./damageEngine";
import { VehicleAssembly } from "./VehicleModels";

export type ObstacleType = "none" | "concrete-barrier" | "guardrail" | "second-vehicle" | "animal" | "utility-pole" | "curb-embankment" | "water-slick";

export interface ObstacleState {
  type: ObstacleType;
  group: THREE.Group;
  update: (progress: number, damage: DamageConfig, severityMult: number) => void;
  dispose: () => void;
}

function smooth01(value: number): number {
  const t = THREE.MathUtils.clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Procedurally generates a cracked concrete texture with spalling and exposed rebar highlights.
 */
function createConcreteTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // Base concrete grey mottled background
  ctx.fillStyle = "#8E8D8A";
  ctx.fillRect(0, 0, 512, 512);

  // Noise specks
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const lum = 120 + Math.random() * 60;
    ctx.fillStyle = `rgb(${lum}, ${lum}, ${lum})`;
    ctx.fillRect(x, y, Math.random() * 3 + 1, Math.random() * 3 + 1);
  }

  // Safety reflective stripe (yellow & black hazard stripes on lower base)
  for (let x = -512; x < 1024; x += 64) {
    ctx.fillStyle = "rgba(241, 196, 15, 0.4)";
    ctx.beginPath();
    ctx.moveTo(x, 400);
    ctx.lineTo(x + 32, 400);
    ctx.lineTo(x + 64, 512);
    ctx.lineTo(x + 32, 512);
    ctx.closePath();
    ctx.fill();
  }

  // Cracks and distress lines
  ctx.strokeStyle = "rgba(40, 40, 40, 0.65)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(180, 200);
  ctx.lineTo(240, 260);
  ctx.lineTo(290, 250);
  ctx.lineTo(360, 310);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(240, 260);
  ctx.lineTo(220, 340);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates a Concrete Jersey Barrier obstacle with impact spall cracking and rebar exposure.
 */
export function createConcreteBarrier(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const group = new THREE.Group();
  const concreteTex = createConcreteTexture();

  const barrierMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    roughness: 0.9,
    metalness: 0.1,
    color: new THREE.Color("#BDC3C7"),
  });

  const rebarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#7F8C8D"),
    metalness: 0.95,
    roughness: 0.35,
  });

  const scorchMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#1C1C1C"),
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });

  // Jersey Barrier profile geometry
  const width = 4.8;
  const height = 1.1;
  const depth = 0.65;
  const profile = new THREE.Shape();
  profile.moveTo(-depth * 0.5, -height * 0.5);
  profile.lineTo(depth * 0.5, -height * 0.5);
  profile.lineTo(depth * 0.34, -height * 0.18);
  profile.lineTo(depth * 0.18, height * 0.5);
  profile.lineTo(-depth * 0.18, height * 0.5);
  profile.lineTo(-depth * 0.34, -height * 0.18);
  profile.closePath();
  const barrierGeo = new THREE.ExtrudeGeometry(profile, { depth: width, steps: 32, bevelEnabled: false });
  barrierGeo.rotateY(Math.PI / 2);
  barrierGeo.translate(-width * 0.5, 0, 0);
  const barrierMesh = new THREE.Mesh(barrierGeo, barrierMat);
  barrierMesh.castShadow = true;
  barrierMesh.receiveShadow = true;
  barrierMesh.frustumCulled = false;

  const originalPositions = new Float32Array(barrierGeo.getAttribute("position").array);

  // Position barrier directly in front of the vehicle impact point
  const barrierPos = impactCenter.clone().addScaledVector(impactVector, -0.28);
  barrierPos.y = height * 0.5;
  barrierMesh.position.copy(barrierPos);

  // Face the incoming vehicle with the broad barrier face; its long axis stays
  // perpendicular to the impact direction.
  const barrierNormal = new THREE.Vector3(impactVector.x, 0, impactVector.z).normalize();
  if (barrierNormal.lengthSq() < 1e-6) barrierNormal.set(0, 0, 1);
  const lookTarget = barrierPos.clone().add(barrierNormal);
  barrierMesh.lookAt(lookTarget);
  group.add(barrierMesh);

  // Exposed Rebar Wires inside the concrete core
  const rebarGroup = new THREE.Group();
  const wireGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.2, 8);
  for (let i = 0; i < 4; i++) {
    const wireMesh = new THREE.Mesh(wireGeo, rebarMat);
    wireMesh.position.set((i - 1.5) * 0.22, height * 0.45, 0.05);
    wireMesh.rotation.z = 0.2 * (i - 1.5);
    rebarGroup.add(wireMesh);
  }
  rebarGroup.position.copy(barrierPos);
  rebarGroup.rotation.copy(barrierMesh.rotation);
  rebarGroup.visible = false;
  group.add(rebarGroup);

  // Scorch & Paint Transfer Decal on Impact Zone
  const scorchGeo = new THREE.PlaneGeometry(1.2, 0.8);
  const scorchMesh = new THREE.Mesh(scorchGeo, scorchMat);
  scorchMesh.position.copy(impactCenter).addScaledVector(impactVector, -0.05);
  scorchMesh.lookAt(impactCenter);
  group.add(scorchMesh);

  // Concrete debris chunks on the ground
  const chunkGeo = new THREE.DodecahedronGeometry(0.08, 0);
  const chunks: { mesh: THREE.Mesh; origin: THREE.Vector3; velocity: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  for (let i = 0; i < 12; i++) {
    const chunk = new THREE.Mesh(chunkGeo, barrierMat);
    const origin = impactCenter.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.75, (Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.3));
    const velocity = impactVector.clone().negate().multiplyScalar(0.45 + Math.random() * 0.8)
      .add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 1.1, (Math.random() - 0.5) * 1.2));
    const spin = new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    chunk.position.copy(origin);
    chunk.scale.setScalar(0.001);
    chunk.castShadow = true;
    group.add(chunk);
    chunks.push({ mesh: chunk, origin, velocity, spin });
  }

  const localImpactCenter = new THREE.Vector3();

  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    if (progress <= 0.18 || damage.severity === "none" || severityMult <= 0) {
      const posAttr = barrierGeo.getAttribute("position") as THREE.BufferAttribute;
      (posAttr.array as Float32Array).set(originalPositions);
      posAttr.needsUpdate = true;
      barrierGeo.computeVertexNormals();
      rebarGroup.visible = false;
      scorchMat.opacity = 0;
      chunks.forEach(({ mesh, origin }) => { mesh.scale.setScalar(0.001); mesh.position.copy(origin); });
      return;
    }

    const p = smooth01((progress - 0.18) / 0.55);
    const impactDepth = (0.08 + damage.maxPenetrationDepth * 0.35) * severityMult * p;

    // Concrete chipping deformation (pitted local concavity)
    const posAttr = barrierGeo.getAttribute("position") as THREE.BufferAttribute;
    const currentPos = posAttr.array as Float32Array;
    const count = posAttr.count;
    barrierMesh.updateMatrixWorld(true);
    const localCenter = barrierMesh.worldToLocal(localImpactCenter.copy(impactCenter));

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const ox = originalPositions[i3]!;
      const oy = originalPositions[i3 + 1]!;
      const oz = originalPositions[i3 + 2]!;

      const dx = ox - localCenter.x;
      const dy = oy - localCenter.y;
      const dz = oz - localCenter.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

      if (dist < 0.9) {
        const falloff = Math.pow(1.0 - dist / 0.9, 2.0);
        // Concrete spalling chunkiness
        const noise = Math.sin(ox * 18.0 + oy * 15.0) * 0.02 * falloff;
        currentPos[i3] = ox - dx * impactDepth * 0.35 * falloff;
        currentPos[i3 + 1] = oy - dy * impactDepth * 0.25 * falloff;
        // Press the impacted face into the barrier instead of bulging it toward the car.
        currentPos[i3 + 2] = oz - (impactDepth * falloff + noise);
      } else {
        currentPos[i3] = ox;
        currentPos[i3 + 1] = oy;
        currentPos[i3 + 2] = oz;
      }
    }
    posAttr.needsUpdate = true;
    barrierGeo.computeVertexNormals();

    // Show rebar and scorch marks on high impact
    if (p > 0.3 && severityMult > 0.4) {
      rebarGroup.visible = true;
      scorchMat.opacity = Math.min(0.85, p * severityMult * 0.9);
    }

    // Concrete chunks scatter and settle
    const debrisProgress = THREE.MathUtils.clamp((p - 0.28) / 0.72, 0, 1);
    chunks.forEach(({ mesh, origin, velocity, spin }, idx) => {
      const reveal = smooth01((p - 0.22 - idx * 0.018) / 0.13);
      if (reveal <= 0) { mesh.scale.setScalar(0.001); return; }
      const flight = debrisProgress * (0.55 + (idx % 4) * 0.12);
      mesh.scale.setScalar((0.55 + (idx % 4) * 0.18) * reveal);
      mesh.position.set(
        origin.x + velocity.x * flight,
        Math.max(0.05, origin.y + velocity.y * flight - 2.2 * flight * flight),
        origin.z + velocity.z * flight,
      );
      mesh.rotation.set(spin.x * flight, spin.y * flight, spin.z * flight);
    });
  };

  const dispose = () => {
    barrierGeo.dispose();
    barrierMat.dispose();
    concreteTex.dispose();
    wireGeo.dispose();
    rebarMat.dispose();
    scorchMat.dispose();
    chunkGeo.dispose();
  };

  return { type: "concrete-barrier", group, update, dispose };
}

/**
 * Creates a Steel Guardrail W-Beam obstacle with support post bending and sheared mounts.
 */
export function createGuardrail(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const group = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#95A5A6"),
    metalness: 0.85,
    roughness: 0.25,
  });

  const postMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#7F8C8D"),
    metalness: 0.7,
    roughness: 0.4,
  });

  // W-Beam corrugated geometry
  const beamLength = 6.0;
  const beamHeight = 0.55;
  const beamGeo = new THREE.BoxGeometry(beamLength, beamHeight, 0.08, 40, 12, 4);
  const beamMesh = new THREE.Mesh(beamGeo, steelMat);
  beamMesh.castShadow = true;
  beamMesh.receiveShadow = true;
  beamMesh.frustumCulled = false;

  const originalPositions = new Float32Array(beamGeo.getAttribute("position").array);

  const guardrailPos = impactCenter.clone().addScaledVector(impactVector, -0.2);
  guardrailPos.y = 0.58;
  beamMesh.position.copy(guardrailPos);

  const railNormal = new THREE.Vector3(impactVector.x, 0, impactVector.z).normalize();
  if (railNormal.lengthSq() < 1e-6) railNormal.set(0, 0, 1);
  const lookTarget = guardrailPos.clone().add(railNormal);
  beamMesh.lookAt(lookTarget);
  group.add(beamMesh);

  // Support I-Beam Posts
  const posts: THREE.Mesh[] = [];
  const postOrigins: THREE.Vector3[] = [];
  const postGeo = new THREE.BoxGeometry(0.12, 1.0, 0.12);
  for (let i = 0; i < 5; i++) {
    const post = new THREE.Mesh(postGeo, postMat);
    const offset = (i - 2) * 1.25;
    post.position.copy(guardrailPos).add(new THREE.Vector3(-impactVector.z * offset, 0.5 - guardrailPos.y, impactVector.x * offset));
    post.castShadow = true;
    group.add(post);
    posts.push(post);
    postOrigins.push(post.position.clone());
  }

  // Torn rail clips and small fragments become visible once the beam fractures.
  const scrapGeo = new THREE.BoxGeometry(0.24, 0.07, 0.09);
  const scraps: { mesh: THREE.Mesh; origin: THREE.Vector3; velocity: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  for (let i = 0; i < 7; i++) {
    const mesh = new THREE.Mesh(scrapGeo, steelMat);
    const origin = impactCenter.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.25));
    const velocity = impactVector.clone().negate().multiplyScalar(0.3 + Math.random() * 0.65)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.25 + Math.random() * 0.75, (Math.random() - 0.5) * 0.8));
    const spin = new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.001);
    mesh.castShadow = true;
    group.add(mesh);
    scraps.push({ mesh, origin, velocity, spin });
  }
  const localImpactCenter = new THREE.Vector3();

  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    if (progress <= 0.18 || damage.severity === "none" || severityMult <= 0) {
      const posAttr = beamGeo.getAttribute("position") as THREE.BufferAttribute;
      (posAttr.array as Float32Array).set(originalPositions);
      posAttr.needsUpdate = true;
      beamGeo.computeVertexNormals();
      posts.forEach((p, idx) => {
        p.rotation.set(0, 0, 0);
        p.position.copy(postOrigins[idx]!);
      });
      scraps.forEach(({ mesh, origin }) => { mesh.scale.setScalar(0.001); mesh.position.copy(origin); });
      return;
    }

    const p = smooth01((progress - 0.18) / 0.55);
    const maxBend = (0.2 + damage.maxPenetrationDepth * 0.9) * severityMult * p;

    // Plastic deformation of W-beam corrugated metal
    const posAttr = beamGeo.getAttribute("position") as THREE.BufferAttribute;
    const currentPos = posAttr.array as Float32Array;
    const count = posAttr.count;
    beamMesh.updateMatrixWorld(true);
    const localCenter = beamMesh.worldToLocal(localImpactCenter.copy(impactCenter));

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const ox = originalPositions[i3]!;
      const oy = originalPositions[i3 + 1]!;
      const oz = originalPositions[i3 + 2]!;

      const dist = Math.abs(ox - localCenter.x);
      if (dist < 2.2) {
        const falloff = Math.cos((dist / 2.2) * (Math.PI / 2));
        const crimp = Math.sin(ox * 12.0) * 0.04 * falloff;
        currentPos[i3] = ox;
        currentPos[i3 + 1] = oy - falloff * maxBend * 0.12;
        currentPos[i3 + 2] = oz - (falloff * maxBend + crimp);
      } else {
        currentPos[i3] = ox;
        currentPos[i3 + 1] = oy;
        currentPos[i3 + 2] = oz;
      }
    }
    posAttr.needsUpdate = true;
    beamGeo.computeVertexNormals();

    // Tilt and shear central support posts
    posts.forEach((post, idx) => {
      const distFromCenter = Math.abs(idx - 2);
      if (distFromCenter === 0) {
        const shear = THREE.MathUtils.clamp((p - 0.25) / 0.75, 0, 1);
        post.rotation.x = shear * maxBend * 0.8;
        post.rotation.z = shear * maxBend * 0.3;
        post.position.y = postOrigins[idx]!.y - shear * 0.12;
      } else if (distFromCenter === 1) {
        post.rotation.x = THREE.MathUtils.clamp((p - 0.1) / 0.9, 0, 1) * maxBend * 0.4;
      }
    });

    const breakProgress = THREE.MathUtils.clamp((p - 0.32) / 0.68, 0, 1);
    scraps.forEach(({ mesh, origin, velocity, spin }, idx) => {
      const reveal = smooth01((p - 0.3 - idx * 0.025) / 0.18);
      if (reveal <= 0) { mesh.scale.setScalar(0.001); return; }
      const flight = breakProgress * (0.4 + (idx % 3) * 0.15);
      mesh.scale.setScalar(reveal);
      mesh.position.set(
        origin.x + velocity.x * flight,
        Math.max(0.04, origin.y + velocity.y * flight - 2.5 * flight * flight),
        origin.z + velocity.z * flight,
      );
      mesh.rotation.set(spin.x * flight, spin.y * flight, spin.z * flight);
    });
  };

  const dispose = () => {
    beamGeo.dispose();
    steelMat.dispose();
    postGeo.dispose();
    postMat.dispose();
    scrapGeo.dispose();
  };

  return { type: "guardrail", group, update, dispose };
}

/**
 * Creates a Second Target Vehicle for two-vehicle collision scenarios (T-bone / Rear-end)
 * with reciprocal deformation and physics-accurate momentum recoil according to Newton's 3rd law.
 */
export function createSecondVehicle(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const targetVehicle = new VehicleAssembly("suv", "titanium", "pbr");

  // Position target vehicle at impact focal point
  const targetPos = impactCenter.clone().addScaledVector(impactVector, -1.8);
  targetPos.y = 0;
  targetVehicle.group.position.copy(targetPos);

  // Angle the target vehicle (perpendicular for T-bone or aligned for rear-end)
  const isLateral = Math.abs(impactVector.x) > Math.abs(impactVector.z);
  if (isLateral) {
    targetVehicle.group.rotation.y = Math.PI / 2;
  } else {
    targetVehicle.group.rotation.y = Math.PI;
  }

  const initialPos = targetVehicle.group.position.clone();
  const initialRot = targetVehicle.group.rotation.clone();

  // Work out which side of the target actually faces the incoming vehicle,
  // then express the reciprocal crush point in the target car's local space.
  const targetSourceDir = impactVector.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -initialRot.y).normalize();
  const targetImpactZone: DamageConfig["impactZone"] = Math.abs(targetSourceDir.x) > Math.abs(targetSourceDir.z)
    ? targetSourceDir.x > 0 ? "side-right" : "side-left"
    : targetSourceDir.z > 0 ? "front" : "rear";
  const targetImpactCenter = targetImpactZone === "front"
    ? new THREE.Vector3(0, 0.5, 2.2)
    : targetImpactZone === "rear"
      ? new THREE.Vector3(0, 0.5, -2.2)
      : new THREE.Vector3(targetImpactZone === "side-right" ? 0.9 : -0.9, 0.5, 0);

  // Create Reciprocal Damage Config for the target vehicle
  const targetDamageConfig: DamageConfig = {
    impactZone: targetImpactZone,
    severity: "severe",
    peakGForce: 3.5,
    deltaV: 35.0,
    impactVector: targetSourceDir.clone().negate(),
    impactCenter: targetImpactCenter,
    crumpleRadius: 1.4,
    maxPenetrationDepth: 0.38,
    stressFactor: 0.8,
    brokenLights: {
      frontLeft: targetImpactZone === "front" || targetImpactZone === "side-left",
      frontRight: targetImpactZone === "front" || targetImpactZone === "side-right",
      rearLeft: targetImpactZone === "rear" || targetImpactZone === "side-left",
      rearRight: targetImpactZone === "rear" || targetImpactZone === "side-right",
    },
    poppedHood: false,
    poppedBumper: true,
    shatteredGlass: true,
    structuralIntegrityPct: 58,
    blownTires: {
      frontLeft: targetImpactZone === "front" || targetImpactZone === "side-left",
      frontRight: targetImpactZone === "front" || targetImpactZone === "side-right",
      rearLeft: targetImpactZone === "rear" || targetImpactZone === "side-left",
      rearRight: targetImpactZone === "rear" || targetImpactZone === "side-right",
    },
    collapsedSuspension: {
      frontLeft: targetImpactZone === "front" || targetImpactZone === "side-left",
      frontRight: targetImpactZone === "front" || targetImpactZone === "side-right",
      rearLeft: targetImpactZone === "rear" || targetImpactZone === "side-left",
      rearRight: targetImpactZone === "rear" || targetImpactZone === "side-right",
    },
    airbagDeployed: true,
    fluidLeak: false,
    doorSeparation: targetImpactZone.startsWith("side"),
    impactAngleDeg: targetImpactZone.startsWith("side") ? 90 : 0,
    overlapPct: targetImpactZone.startsWith("side") ? 55 : 100,
  };

  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    if (progress <= 0.18 || damage.severity === "none" || severityMult <= 0) {
      targetVehicle.group.position.copy(initialPos);
      targetVehicle.group.rotation.copy(initialRot);
      targetVehicle.applyDamage(targetDamageConfig, 0.0);
      return;
    }

    const raw = THREE.MathUtils.clamp((progress - 0.18) / 0.55, 0, 1);
    const p = smooth01(raw);

    // Momentum Transfer: Mass-proportional displacement vector (m1 v1 = m2 v2)
    const displacementDist = (0.2 + damage.deltaV * 0.02) * severityMult * p;
    const recoilVec = impactVector.clone().negate().multiplyScalar(displacementDist);

    targetVehicle.group.position.copy(initialPos).add(recoilVec);

    // Yaw spin from off-center collision torque
    const yawTorque = (impactCenter.x * 0.35 + 0.1) * severityMult * p;
    targetVehicle.group.rotation.y = initialRot.y + yawTorque;
    targetVehicle.group.rotation.z = Math.sin(raw * Math.PI) * 0.12 * severityMult;

    // Apply reciprocal crumple deformation to the target vehicle
    targetDamageConfig.maxPenetrationDepth = damage.maxPenetrationDepth * 0.85 * severityMult;
    targetVehicle.applyDamage(targetDamageConfig, p);
  };

  const dispose = () => {
    targetVehicle.dispose();
  };

  return { type: "second-vehicle", group: targetVehicle.group, update, dispose };
}

/** Builds a simple low-poly deer silhouette and animates it recoiling at impact. */
function createAnimal(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const group = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({ color: "#8b5a36", roughness: 0.9, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: "#34251b", roughness: 0.85, flatShading: true });
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.58, 12, 8), coat);
  torso.scale.set(1.25, 0.66, 0.58);
  torso.position.y = 0.96;
  group.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.37, 10, 8), coat);
  chest.scale.set(0.8, 1.1, 0.8);
  chest.position.set(0, 1.02, 0.48);
  group.add(chest);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.25, 0.72, 8), coat);
  neck.position.set(0, 1.32, 0.72);
  neck.rotation.x = -0.52;
  group.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), coat);
  head.scale.set(0.82, 0.86, 1.2);
  head.position.set(0, 1.57, 0.98);
  group.add(head);
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), dark);
  muzzle.position.set(0, 1.5, 1.2);
  group.add(muzzle);
  const legs: THREE.Mesh[] = [];
  for (const x of [-0.34, 0.34]) {
    for (const z of [-0.38, 0.42]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.045, 0.66, 6), dark);
      leg.position.set(x, 0.45, z);
      leg.rotation.x = z > 0 ? -0.08 : 0.08;
      group.add(leg);
      legs.push(leg);
    }
  }
  // Short branching antlers make the animal legible at dashboard scale.
  const antlerMaterial = new THREE.MeshStandardMaterial({ color: "#d4c19a", roughness: 0.9 });
  for (const side of [-1, 1]) {
    const antler = new THREE.Group();
    antler.position.set(side * 0.12, 1.77, 0.95);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.42, 5), antlerMaterial);
    stem.position.y = 0.18;
    antler.add(stem);
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.22, 5), antlerMaterial);
    tine.position.set(side * 0.08, 0.29, 0);
    tine.rotation.z = side * 0.55;
    antler.add(tine);
    group.add(antler);
  }
  const initial = impactCenter.clone().addScaledVector(impactVector, -1.45);
  initial.y = 0;
  group.position.copy(initial);
  group.rotation.y = Math.PI / 2;
  const startRotation = group.rotation.z;
  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    const p = smooth01(THREE.MathUtils.clamp((progress - 0.2) / 0.42, 0, 1));
    group.position.copy(initial).addScaledVector(impactVector, -0.7 * p * severityMult);
    group.rotation.z = startRotation + 0.7 * p * severityMult;
    legs.forEach((leg, index) => {
      const side = index % 2 === 0 ? -1 : 1;
      leg.rotation.x = (side * 0.08) + p * side * 0.8 * severityMult;
    });
    group.visible = damage.severity !== "none";
  };
  const dispose = () => {
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material.dispose();
      }
    });
  };
  return { type: "animal", group, update, dispose };
}

/**
 * Creates a Utility Pole / Sign obstacle that snaps at the base with realistic toppling pivot physics.
 */
export function createUtilityPole(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5D4037"),
    roughness: 0.95,
    metalness: 0.05,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#7F8C8D"),
    metalness: 0.9,
    roughness: 0.2,
  });

  // Main Pole Cylinder
  const poleHeight = 5.2;
  const poleRadius = 0.14;
  const poleGeo = new THREE.CylinderGeometry(poleRadius * 0.85, poleRadius, poleHeight, 16);
  const poleMesh = new THREE.Mesh(poleGeo, woodMat);
  poleMesh.position.y = poleHeight * 0.5;
  poleMesh.castShadow = true;

  // The short rooted stump stays in place after the pole shears at ground level.
  const stumpGeo = new THREE.CylinderGeometry(poleRadius, poleRadius * 1.08, 0.56, 12);
  const stump = new THREE.Mesh(stumpGeo, woodMat);
  stump.castShadow = true;

  // Pivot group anchored at the base of the pole on ground
  const pivotGroup = new THREE.Group();
  const poleBasePos = impactCenter.clone().addScaledVector(impactVector, -0.2);
  poleBasePos.y = 0;
  stump.position.copy(poleBasePos);
  stump.position.y = 0.28;
  pivotGroup.position.copy(poleBasePos);

  // Upper Street Sign / Light fixture
  const signGeo = new THREE.BoxGeometry(0.8, 0.45, 0.04);
  const signMesh = new THREE.Mesh(signGeo, metalMat);
  signMesh.position.set(0.35, poleHeight * 0.88, 0);

  // Sheared base splinter chunks
  const splinterGeo = new THREE.ConeGeometry(0.06, 0.4, 6);
  const toppleAxis = new THREE.Vector3(-impactVector.z, 0, impactVector.x).normalize();
  const debrisGroup = new THREE.Group();
  const splinters: { mesh: THREE.Mesh; origin: THREE.Vector3; velocity: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  for (let i = 0; i < 4; i++) {
    const splinter = new THREE.Mesh(splinterGeo, woodMat);
    const origin = poleBasePos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.18, (Math.random() - 0.5) * 0.25));
    const velocity = impactVector.clone().negate().multiplyScalar(0.2 + Math.random() * 0.4)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.75, 0.6 + Math.random() * 0.65, (Math.random() - 0.5) * 0.75));
    const spin = new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
    splinter.position.copy(origin);
    splinter.scale.setScalar(0.001);
    splinter.castShadow = true;
    debrisGroup.add(splinter);
    splinters.push({ mesh: splinter, origin, velocity, spin });
  }

  pivotGroup.add(poleMesh, signMesh);
  group.add(pivotGroup);
  group.add(stump, debrisGroup);

  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    if (progress <= 0.18 || damage.severity === "none" || severityMult <= 0) {
      pivotGroup.rotation.set(0, 0, 0);
      splinters.forEach(({ mesh, origin }) => { mesh.scale.setScalar(0.001); mesh.position.copy(origin); });
      return;
    }

    const p = Math.min(1.0, (progress - 0.18) / 0.55);
    const maxToppleAngle = Math.min(1.48, (0.55 + damage.peakGForce * 0.16) * severityMult);
    const snap = THREE.MathUtils.clamp((p - 0.18) / 0.82, 0, 1);
    const snapEase = snap * snap * (3 - 2 * snap);

    // The trunk flexes briefly, then shears at the rooted stump and falls as one piece.
    pivotGroup.quaternion.setFromAxisAngle(toppleAxis, p * 0.08 + snapEase * maxToppleAngle);

    // Small wood fragments burst from the break and fall back to the road.
    splinters.forEach(({ mesh, origin, velocity, spin }, idx) => {
      const reveal = severityMult > 0.3 ? smooth01((p - 0.18 - idx * 0.035) / 0.15) : 0;
      if (reveal <= 0) { mesh.scale.setScalar(0.001); return; }
      const flight = (p - 0.18) * 0.8;
      mesh.scale.setScalar(reveal);
      mesh.position.set(origin.x + velocity.x * flight, Math.max(0.04, origin.y + velocity.y * flight - 2.8 * flight * flight), origin.z + velocity.z * flight);
      mesh.rotation.set(spin.x * flight, spin.y * flight, spin.z * flight);
    });
  };

  const dispose = () => {
    poleGeo.dispose();
    stumpGeo.dispose();
    woodMat.dispose();
    metalMat.dispose();
    signGeo.dispose();
    splinterGeo.dispose();
  };

  return { type: "utility-pole", group, update, dispose };
}

/**
 * Creates a roadside concrete curb & grass embankment that acts as a tripping mechanism for rollover tests.
 */
export function createCurbEmbankment(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const group = new THREE.Group();

  const curbMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#95A5A6"),
    roughness: 0.85,
    metalness: 0.1,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#F39C12"),
    roughness: 0.7,
    metalness: 0.15,
  });

  const grassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#27AE60"),
    roughness: 0.95,
    metalness: 0.05,
  });

  const side = impactCenter.x < 0 ? -1 : 1;

  // Roadside Curbstone (15cm high step), placed beside the incoming impact path.
  const curbGeo = new THREE.BoxGeometry(0.35, 0.16, 12.0);
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.position.set(side * 1.2, 0.08, 0);
  curbMesh.castShadow = true;
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // Yellow hazard chamfer top edge
  const chamferGeo = new THREE.BoxGeometry(0.12, 0.04, 12.0);
  const chamferMesh = new THREE.Mesh(chamferGeo, hazardMat);
  chamferMesh.position.set(side * 1.12, 0.16, 0);
  group.add(chamferMesh);

  // Grassy ditch / slope verge
  const grassGeo = new THREE.PlaneGeometry(3.5, 12.0);
  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.rotation.x = -Math.PI / 2;
  grassMesh.rotation.y = side * 0.18; // Slight ditch incline
  grassMesh.position.set(side * 3.0, 0.12, 0);
  grassMesh.receiveShadow = true;
  group.add(grassMesh);

  const chipGeo = new THREE.DodecahedronGeometry(0.07, 0);
  const chips: { mesh: THREE.Mesh; origin: THREE.Vector3; velocity: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Mesh(chipGeo, curbMat);
    const origin = impactCenter.clone().add(new THREE.Vector3(side * 1.15 + (Math.random() - 0.5) * 0.24, 0.12, (Math.random() - 0.5) * 0.8));
    const velocity = new THREE.Vector3(side * (0.25 + Math.random() * 0.35), 0.45 + Math.random() * 0.5, (Math.random() - 0.5) * 0.7);
    const spin = new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.001);
    group.add(mesh);
    chips.push({ mesh, origin, velocity, spin });
  }

  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    const p = smooth01((progress - 0.2) / 0.55);
    const chipProgress = damage.severity === "none" ? 0 : p;
    chamferMesh.scale.y = 1.0 - chipProgress * 0.25 * severityMult;
    chips.forEach(({ mesh, origin, velocity, spin }, idx) => {
      const reveal = smooth01((chipProgress - 0.14 - idx * 0.03) / 0.2);
      if (reveal <= 0) { mesh.scale.setScalar(0.001); mesh.position.copy(origin); return; }
      const flight = reveal * 0.5;
      mesh.scale.setScalar(reveal);
      mesh.position.set(origin.x + velocity.x * flight, Math.max(0.04, origin.y + velocity.y * flight - 2.7 * flight * flight), origin.z + velocity.z * flight);
      mesh.rotation.set(spin.x * flight, spin.y * flight, spin.z * flight);
    });
  };

  const dispose = () => {
    curbGeo.dispose();
    chamferGeo.dispose();
    grassGeo.dispose();
    chipGeo.dispose();
    curbMat.dispose();
    hazardMat.dispose();
    grassMat.dispose();
  };

  return { type: "curb-embankment", group, update, dispose };
}

/**
 * Creates a dynamic glossy water puddle / wet road slick for aquaplaning & 360 skid simulations.
 */
export function createWaterSlick(impactCenter: THREE.Vector3, impactVector: THREE.Vector3): ObstacleState {
  const group = new THREE.Group();

  const puddleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#1B2631"),
    roughness: 0.05,
    metalness: 0.85,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });

  const splashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#EBF5FB"),
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });

  // Main water slick overlay on asphalt
  const slickGeo = new THREE.CircleGeometry(2.4, 32);
  const slickMesh = new THREE.Mesh(slickGeo, puddleMat);
  slickMesh.rotation.x = -Math.PI / 2;
  slickMesh.position.set(0, 0.008, 0);
  slickMesh.receiveShadow = true;
  group.add(slickMesh);

  // Secondary splash ring
  const ringGeo = new THREE.RingGeometry(1.8, 3.2, 32);
  const ringMesh = new THREE.Mesh(ringGeo, splashMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.set(0, 0.012, 0);
  group.add(ringMesh);

  const dropletGeo = new THREE.SphereGeometry(0.045, 7, 5);
  const droplets: { mesh: THREE.Mesh; origin: THREE.Vector3; velocity: THREE.Vector3 }[] = [];
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const origin = new THREE.Vector3(Math.cos(angle) * 0.28, 0.04, Math.sin(angle) * 0.28);
    const velocity = new THREE.Vector3(Math.cos(angle) * (0.65 + (i % 3) * 0.15), 0.8 + (i % 4) * 0.16, Math.sin(angle) * (0.65 + (i % 3) * 0.15));
    const mesh = new THREE.Mesh(dropletGeo, splashMat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.001);
    group.add(mesh);
    droplets.push({ mesh, origin, velocity });
  }

  const update = (progress: number, damage: DamageConfig, severityMult: number) => {
    const pulse = smooth01((progress - 0.15) / 0.7);
    splashMat.opacity = Math.sin(pulse * Math.PI) * 0.48;
    ringMesh.scale.setScalar(1.0 + pulse * 1.2);
    droplets.forEach(({ mesh, origin, velocity }, idx) => {
      const reveal = smooth01((pulse - idx * 0.035) / 0.2);
      if (!reveal) { mesh.scale.setScalar(0.001); mesh.position.copy(origin); return; }
      const flight = THREE.MathUtils.clamp((pulse - 0.12) / 0.75, 0, 1);
      mesh.scale.setScalar(reveal);
      mesh.position.set(origin.x + velocity.x * flight, Math.max(0.025, origin.y + velocity.y * flight - 1.7 * flight * flight), origin.z + velocity.z * flight);
    });
  };

  const dispose = () => {
    slickGeo.dispose();
    ringGeo.dispose();
    dropletGeo.dispose();
    puddleMat.dispose();
    splashMat.dispose();
  };

  return { type: "water-slick", group, update, dispose };
}

/**
 * Maps arbitrary strings from telemetry/data uploads into supported ObstacleTypes with safe fallback.
 */
export function normalizeObstacleType(rawType?: string | null): ObstacleType {
  if (!rawType) return "none";
  const s = rawType.toLowerCase().trim();

  if (s === "none" || s.includes("no obstacle") || s.includes("vehicle only") || s.includes("without object") || s.includes("clear")) {
    return "none";
  }
  if (s.includes("animal") || s.includes("deer") || s.includes("wildlife")) return "animal";
  if (s.includes("runoff") || s.includes("rollover") || s.includes("curb")) return "curb-embankment";
  if (s.includes("curb") || s.includes("ditch") || s.includes("verge") || s.includes("embankment") || s.includes("tripped")) {
    return "curb-embankment";
  }
  if (s.includes("water") || s.includes("slick") || s.includes("puddle") || s.includes("aquaplane") || s.includes("hydroplane") || s.includes("wet")) {
    return "water-slick";
  }
  if (s.includes("pole") || s.includes("tree") || s.includes("sign") || s.includes("lamp") || s.includes("post")) {
    return "utility-pole";
  }
  // Only create a second car when the source explicitly describes another
  // vehicle or a two-vehicle collision pattern. Generic "collision" wording
  // often means an unknown object and was causing phantom target cars.
  if (
    ["vehicle", "car", "suv", "truck", "sedan", "coupe", "second-vehicle"].includes(s) ||
    s.includes("second vehicle") ||
    s.includes("another vehicle") ||
    s.includes("other vehicle") ||
    s.includes("vehicle-to-vehicle") ||
    s.includes("car-to-car") ||
    s.includes("rear-end") ||
    s.includes("head-on") ||
    s.includes("headon") ||
    s.includes("broadside") ||
    s.includes("sideswipe") ||
    s.includes("pileup")
  ) {
    return "second-vehicle";
  }
  if (s.includes("guardrail") || s.includes("metal barrier") || s.includes("rail") || s.includes("fence")) {
    return "guardrail";
  }
  if (s.includes("wall") || s.includes("barrier") || s.includes("jersey") || s.includes("concrete") || s.includes("pillar")) {
    return "concrete-barrier";
  }

  return "none";
}

/**
 * Factory for creating the active obstacle based on type.
 */
export function buildObstacle(
  type: ObstacleType,
  impactCenter: THREE.Vector3,
  impactVector: THREE.Vector3,
): ObstacleState {
  const normType = normalizeObstacleType(type);
  switch (normType) {
    case "none":
      return {
        type: "none",
        group: new THREE.Group(),
        update: () => {},
        dispose: () => {},
      };
    case "concrete-barrier":
      return createConcreteBarrier(impactCenter, impactVector);
    case "guardrail":
      return createGuardrail(impactCenter, impactVector);
    case "second-vehicle":
      return createSecondVehicle(impactCenter, impactVector);
    case "animal":
      return createAnimal(impactCenter, impactVector);
    case "utility-pole":
      return createUtilityPole(impactCenter, impactVector);
    case "curb-embankment":
      return createCurbEmbankment(impactCenter, impactVector);
    case "water-slick":
      return createWaterSlick(impactCenter, impactVector);
    default:
      return {
        type: "none",
        group: new THREE.Group(),
        update: () => {},
        dispose: () => {},
      };
  }
}


