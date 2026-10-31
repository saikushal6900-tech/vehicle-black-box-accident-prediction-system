import * as THREE from "three";
import { deformGeometry, applyStressHeatmap, createSpiderwebGlassTexture, type DamageConfig } from "./damageEngine";

// Reused transforms: the body parts are separate meshes, but impact data is
// expressed in vehicle space. Convert the hit point and vector to each part's
// original local space before deforming its vertices.
const _partImpactCenter = new THREE.Vector3();
const _partImpactVector = new THREE.Vector3();
const _partInverseRotation = new THREE.Quaternion();

export type VehicleBodyStyle = "sedan" | "suv" | "coupe";

export type PaintColorKey = "crimson" | "cyber-blue" | "pearl-white" | "obsidian" | "titanium";

export const PAINT_COLORS: Record<PaintColorKey, { name: string; hex: string }> = {
  crimson: { name: "Velocity Crimson", hex: "#D63031" },
  "cyber-blue": { name: "Midnight Cobalt", hex: "#0984E3" },
  "pearl-white": { name: "Pearl White", hex: "#ECEFF1" },
  obsidian: { name: "Obsidian Black", hex: "#1E272E" },
  titanium: { name: "Titanium Grey", hex: "#718093" },
};

export type RenderMode = "pbr" | "heatmap" | "wireframe" | "xray";

export interface VehiclePartRecord {
  mesh: THREE.Mesh;
  originalPositions: Float32Array;
  partType: "body" | "hood" | "bumper" | "glass" | "wheel" | "door" | "airbag";
  originalTransform: { pos: THREE.Vector3; rot: THREE.Euler };
}

export interface WheelAssemblyRecord {
  cornerKey: "frontLeft" | "frontRight" | "rearLeft" | "rearRight";
  group: THREE.Group;
  tireMesh: THREE.Mesh;
  rimMesh: THREE.Mesh;
  originalGroupPos: THREE.Vector3;
  originalGroupRot: THREE.Euler;
}

/**
 * Creates an iridescent oil/coolant puddle texture for under-chassis fluid leakage.
 */
function createFluidLeakTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, 256, 256);

  // Radial dark amber/black oil puddle with neon green coolant rim
  const grad = ctx.createRadialGradient(128, 128, 15, 128, 128, 115);
  grad.addColorStop(0, "rgba(20, 15, 10, 0.92)");
  grad.addColorStop(0.5, "rgba(35, 30, 20, 0.85)");
  grad.addColorStop(0.8, "rgba(46, 204, 113, 0.45)"); // Coolant green fringe
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = grad;
  ctx.beginPath();
  // Irregular puddle edge
  for (let a = 0; a < Math.PI * 2; a += 0.2) {
    const r = 100 + Math.sin(a * 4.0) * 12 + Math.cos(a * 7.0) * 8;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    if (a === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Subtle molded tread pattern for the tire's curved surface. */
function createTireTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#292B2B";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "#141616";
  ctx.lineWidth = 5;
  for (let x = -256; x < 512; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 50, 256);
    ctx.moveTo(x + 13, 0);
    ctx.lineTo(x - 37, 256);
    ctx.stroke();
  }
  ctx.strokeStyle = "#383A39";
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class VehicleAssembly {
  public group: THREE.Group;
  public parts: VehiclePartRecord[] = [];
  public wheelAssemblies: WheelAssemblyRecord[] = [];
  public driverAirbag: THREE.Mesh | null = null;
  public passengerAirbag: THREE.Mesh | null = null;
  public fluidPuddleMesh: THREE.Mesh | null = null;
  public style: VehicleBodyStyle;
  public paintColor: PaintColorKey;
  public renderMode: RenderMode;

  private spiderwebTex: THREE.Texture | null = null;
  private fluidTex: THREE.Texture | null = null;
  private tireTex: THREE.Texture | null = null;

  private materials: {
    paint: THREE.MeshPhysicalMaterial;
    glass: THREE.MeshPhysicalMaterial;
    windshield: THREE.MeshPhysicalMaterial;
    trim: THREE.MeshStandardMaterial;
    chrome: THREE.MeshStandardMaterial;
    tire: THREE.MeshStandardMaterial;
    rim: THREE.MeshStandardMaterial;
    brakeDisc: THREE.MeshStandardMaterial;
    brakeCaliper: THREE.MeshStandardMaterial;
    headlampLeft: THREE.MeshStandardMaterial;
    headlampRight: THREE.MeshStandardMaterial;
    taillampLeft: THREE.MeshStandardMaterial;
    taillampRight: THREE.MeshStandardMaterial;
    interior: THREE.MeshStandardMaterial;
    airbag: THREE.MeshStandardMaterial;
    fluidPuddle: THREE.MeshBasicMaterial;
    xrayChassis: THREE.MeshPhysicalMaterial;
  };

  constructor(style: VehicleBodyStyle = "sedan", paintColor: PaintColorKey = "crimson", renderMode: RenderMode = "pbr") {
    this.style = style;
    this.paintColor = paintColor;
    this.renderMode = renderMode;
    this.group = new THREE.Group();

    this.materials = this.createMaterials();
    this.buildVehicle();
  }

  private createMaterials() {
    const colorHex = PAINT_COLORS[this.paintColor].hex;

    const paint = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      metalness: 0.48,
      roughness: 0.27,
      clearcoat: 0.82,
      clearcoatRoughness: 0.16,
      reflectivity: 0.72,
    });

    const glass = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#43515C"),
      metalness: 0.04,
      roughness: 0.16,
      transmission: 0.42,
      transparent: true,
      opacity: 0.78,
      ior: 1.52,
      clearcoat: 0.35,
    });

    const windshield = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#56636C"),
      metalness: 0.04,
      roughness: 0.12,
      transmission: 0.32,
      transparent: true,
      opacity: 0.82,
      ior: 1.52,
      clearcoat: 0.45,
    });

    const trim = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#22272B"),
      metalness: 0.2,
      roughness: 0.7,
    });

    const chrome = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#DFE4EA"),
      metalness: 0.95,
      roughness: 0.1,
    });

    this.tireTex = createTireTexture();
    const tire = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#131518"),
      map: this.tireTex,
      bumpMap: this.tireTex,
      bumpScale: 0.018,
      roughness: 0.9,
      metalness: 0.05,
    });

    const rim = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#2F3542"),
      metalness: 0.9,
      roughness: 0.2,
    });

    const brakeDisc = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#747D8C"),
      metalness: 0.85,
      roughness: 0.35,
    });

    const brakeCaliper = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#E74C3C"),
      metalness: 0.6,
      roughness: 0.3,
    });

    const headlampLeft = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFF6DD"),
      emissive: new THREE.Color("#FFE7A3"),
      emissiveIntensity: 0.75,
      roughness: 0.1,
    });

    const headlampRight = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFF6DD"),
      emissive: new THREE.Color("#FFE7A3"),
      emissiveIntensity: 0.75,
      roughness: 0.1,
    });

    const taillampLeft = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFEBEE"),
      emissive: new THREE.Color("#FF1744"),
      emissiveIntensity: 2.5,
      roughness: 0.1,
    });

    const taillampRight = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#FFEBEE"),
      emissive: new THREE.Color("#FF1744"),
      emissiveIntensity: 2.5,
      roughness: 0.1,
    });

    const interior = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#171C1B"),
      roughness: 0.8,
    });

    const airbag = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#F5F6FA"),
      roughness: 0.85,
      metalness: 0.05,
    });

    this.fluidTex = createFluidLeakTexture();
    const fluidPuddle = new THREE.MeshBasicMaterial({
      map: this.fluidTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });

    const xrayChassis = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#0984E3"),
      emissive: new THREE.Color("#00A8FF"),
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.35,
      wireframe: true,
    });

    return {
      paint,
      glass,
      windshield,
      trim,
      chrome,
      tire,
      rim,
      brakeDisc,
      brakeCaliper,
      headlampLeft,
      headlampRight,
      taillampLeft,
      taillampRight,
      interior,
      airbag,
      fluidPuddle,
      xrayChassis,
    };
  }

  private registerPart(
    mesh: THREE.Mesh,
    partType: "body" | "hood" | "bumper" | "glass" | "wheel" | "door" | "airbag",
  ) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const posAttr = mesh.geometry.getAttribute("position");
    const originalPositions = new Float32Array(posAttr.array);

    this.parts.push({
      mesh,
      originalPositions,
      partType,
      originalTransform: {
        pos: mesh.position.clone(),
        rot: mesh.rotation.clone(),
      },
    });

    this.group.add(mesh);
  }

  /** A softly chamfered shell keeps the body readable under both studio and crash lighting. */
  private createShellGeometry(width: number, height: number, length: number, bevel: number) {
    const x = width / 2;
    const y = height / 2;
    const r = Math.min(bevel, x * 0.24, y * 0.3);
    const shape = new THREE.Shape();
    shape.moveTo(-x + r, -y);
    shape.lineTo(x - r, -y);
    shape.quadraticCurveTo(x, -y, x, -y + r);
    shape.lineTo(x, y - r);
    shape.quadraticCurveTo(x, y, x - r, y);
    shape.lineTo(-x + r, y);
    shape.quadraticCurveTo(-x, y, -x, y - r);
    shape.lineTo(-x, -y + r);
    shape.quadraticCurveTo(-x, -y, -x + r, -y);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: length,
      steps: 8,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: r * 0.32,
      bevelThickness: r * 0.32,
      curveSegments: 4,
    });
    geometry.translate(0, 0, -length / 2);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** A pitched four-door/coupe cabin profile, extruded to full body width. */
  private createCabinGeometry(width: number, height: number, length: number) {
    const halfLength = length / 2;
    const profile = new THREE.Shape();
    profile.moveTo(-halfLength * 0.94, 0);
    profile.lineTo(halfLength * 0.91, 0);
    profile.lineTo(halfLength * 0.57, height);
    profile.lineTo(-halfLength * 0.55, height);
    profile.closePath();
    const geometry = new THREE.ExtrudeGeometry(profile, {
      depth: width,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.035,
      bevelThickness: 0.025,
      curveSegments: 8,
    });
    // Shape X is car length (+Z at the nose); extrusion is centered across X.
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(width / 2, 0, 0);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Lower body side profile with raised hood/deck and real wheel-arch relief. */
  private createLowerBodyGeometry(
    width: number,
    height: number,
    length: number,
    groundClearance: number,
    wheelbase: number,
    wheelRadius: number,
  ) {
    const halfLength = length * 0.47;
    const floorY = groundClearance + 0.035;
    const archRadius = wheelRadius + 0.055;
    const rearWheelZ = -wheelbase;
    const frontWheelZ = wheelbase;
    const shape = new THREE.Shape();

    shape.moveTo(-halfLength, groundClearance + height * 0.18);
    shape.lineTo(-halfLength * 0.98, floorY);
    shape.lineTo(rearWheelZ - archRadius - 0.06, floorY);
    shape.lineTo(rearWheelZ - archRadius, wheelRadius);
    shape.absarc(rearWheelZ, wheelRadius, archRadius, Math.PI, 0, true);
    shape.lineTo(rearWheelZ + archRadius + 0.06, floorY);
    shape.lineTo(frontWheelZ - archRadius - 0.06, floorY);
    shape.lineTo(frontWheelZ - archRadius, wheelRadius);
    shape.absarc(frontWheelZ, wheelRadius, archRadius, Math.PI, 0, true);
    shape.lineTo(frontWheelZ + archRadius + 0.06, floorY);
    shape.lineTo(halfLength * 0.98, floorY);
    shape.lineTo(halfLength, groundClearance + height * 0.2);
    shape.lineTo(halfLength * 0.98, groundClearance + height * 0.29);
    shape.lineTo(length * 0.39, groundClearance + height * 0.35);
    shape.lineTo(length * 0.30, groundClearance + height * 0.43);
    shape.lineTo(length * 0.10, groundClearance + height * 0.44);
    shape.lineTo(-length * 0.26, groundClearance + height * 0.42);
    shape.lineTo(-length * 0.38, groundClearance + height * 0.34);
    shape.lineTo(-halfLength, groundClearance + height * 0.27);
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.045,
      bevelThickness: 0.035,
      curveSegments: 12,
    });
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(width / 2, 0, 0);
    geometry.computeVertexNormals();
    return geometry;
  }

  private createSideGlassGeometry(width: number, height: number) {
    const shape = new THREE.Shape();
    shape.moveTo(-width * 0.5, 0);
    shape.lineTo(width * 0.5, 0);
    shape.lineTo(width * 0.30, height);
    shape.lineTo(-width * 0.34, height);
    shape.closePath();
    return new THREE.ShapeGeometry(shape, 8);
  }

  private addDetail(geometry: THREE.BufferGeometry, material: THREE.Material, position: THREE.Vector3) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildVehicle() {
    const isSuv = this.style === "suv";
    const isCoupe = this.style === "coupe";

    const width = isSuv ? 1.95 : isCoupe ? 1.92 : 1.84;
    const length = isSuv ? 4.75 : isCoupe ? 4.55 : 4.65;
    const height = isSuv ? 1.62 : isCoupe ? 1.28 : 1.44;
    const groundClearance = isSuv ? 0.34 : isCoupe ? 0.22 : 0.26;
    const wheelRadius = isSuv ? 0.38 : isCoupe ? 0.33 : 0.34;
    const wheelTrack = width * 0.48;
    const wheelbase = length * 0.32;

    // ── 1. Main Lower Body Shell (Subdivided for high-density crumpling) ──
    const bodyGeo = this.createLowerBodyGeometry(width * 0.96, height, length, groundClearance, wheelbase, wheelRadius);
    const bodyMesh = new THREE.Mesh(bodyGeo, this.materials.paint);
    this.registerPart(bodyMesh, "body");

    // ── 2. Cabin / Roof Shell ──
    const cabinLength = isSuv ? length * 0.62 : isCoupe ? length * 0.46 : length * 0.52;
    const cabinWidth = width * 0.86;
    const cabinHeight = height * 0.48;
    const cabinZOffset = isSuv ? -0.15 : isCoupe ? -0.22 : -0.12;

    const cabinGeo = this.createCabinGeometry(cabinWidth, cabinHeight, cabinLength);
    const cabinMesh = new THREE.Mesh(cabinGeo, this.materials.paint);
    const cabinBaseY = groundClearance + height * 0.38;
    cabinMesh.position.set(0, cabinBaseY, cabinZOffset);
    this.registerPart(cabinMesh, "body");

    // ── 3. Hood (Separate mesh for pop-up / accordion crumple) ──
    const hoodLength = length * 0.28;
    const hoodGeo = new THREE.BoxGeometry(width * 0.84, 0.08, hoodLength, 20, 4, 18);
    const hoodMesh = new THREE.Mesh(hoodGeo, this.materials.paint);
    hoodMesh.position.set(0, groundClearance + height * 0.43, length * 0.3);
    this.registerPart(hoodMesh, "hood");

    // ── 4. Front Bumper Assembly ──
    const fbGeo = new THREE.BoxGeometry(width * 0.98, height * 0.32, 0.28, 24, 8, 8);
    const fbMesh = new THREE.Mesh(fbGeo, this.materials.trim);
    fbMesh.position.set(0, groundClearance + height * 0.16, length * 0.48);
    this.registerPart(fbMesh, "bumper");

    // Front Grille insert
    const grilleGeo = new THREE.BoxGeometry(width * 0.48, height * 0.15, 0.035);
    this.addDetail(grilleGeo, this.materials.trim, new THREE.Vector3(0, groundClearance + height * 0.2, length * 0.48 + 0.145));
    for (let i = -2; i <= 2; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(width * 0.43, 0.012, 0.012), this.materials.chrome);
      slat.position.set(0, groundClearance + height * 0.2 + i * 0.025, length * 0.48 + 0.169);
      this.group.add(slat);
    }
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), this.materials.chrome);
    badge.position.set(0, groundClearance + height * 0.2, length * 0.48 + 0.178);
    this.group.add(badge);

    // ── 5. Rear Bumper Assembly ──
    const rbGeo = new THREE.BoxGeometry(width * 0.96, height * 0.34, 0.28, 24, 8, 8);
    const rbMesh = new THREE.Mesh(rbGeo, this.materials.trim);
    rbMesh.position.set(0, groundClearance + height * 0.18, -length * 0.48);
    this.registerPart(rbMesh, "bumper");

    // ── 6. Doors (Left & Right for forensic panel separation / ajar gaps) ──
    const doorGeo = new THREE.BoxGeometry(0.035, height * 0.34, length * 0.34, 12, 6, 12);
    const doorLeft = new THREE.Mesh(doorGeo, this.materials.paint);
    doorLeft.position.set(-width * 0.46, groundClearance + height * 0.24, 0.1);
    this.registerPart(doorLeft, "door");

    const doorRight = new THREE.Mesh(doorGeo, this.materials.paint);
    doorRight.position.set(width * 0.46, groundClearance + height * 0.24, 0.1);
    this.registerPart(doorRight, "door");

    // Fine door shut-lines, handles, mirrors and rocker trim give the body scale and definition.
    const seamMaterial = this.materials.trim;
    const handleMaterial = this.materials.chrome;
    for (const side of [-1, 1]) {
      const xSide = side * (width * 0.46 + 0.008);
      for (const z of [-length * 0.16, length * 0.16]) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, height * 0.36, 0.012), seamMaterial);
        seam.position.set(xSide, groundClearance + height * 0.25, z);
        this.group.add(seam);
      }
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.035, 0.16), handleMaterial);
      handle.position.set(side * (width * 0.46 + 0.02), groundClearance + height * 0.31, -0.015);
      this.group.add(handle);

      const mirrorStem = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.045), this.materials.trim);
      mirrorStem.position.set(side * (cabinWidth * 0.52 + 0.04), groundClearance + height * 0.55, cabinZOffset + cabinLength * 0.24);
      this.group.add(mirrorStem);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.1, 0.12), this.materials.paint);
      mirror.position.set(side * (cabinWidth * 0.57 + 0.055), groundClearance + height * 0.57, cabinZOffset + cabinLength * 0.24);
      this.group.add(mirror);

      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, length * 0.38), this.materials.trim);
      skirt.position.set(side * (width * 0.49), groundClearance + height * 0.045, 0);
      this.group.add(skirt);

      // Fine shoulder and rocker creases catch studio reflections like pressed sheet metal.
      const shoulder = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * width * 0.46, groundClearance + height * 0.34, -length * 0.43),
        new THREE.Vector3(side * width * 0.46, groundClearance + height * 0.37, -length * 0.18),
        new THREE.Vector3(side * width * 0.46, groundClearance + height * 0.37, length * 0.18),
        new THREE.Vector3(side * width * 0.46, groundClearance + height * 0.34, length * 0.42),
      ]);
      const shoulderLine = new THREE.Mesh(new THREE.TubeGeometry(shoulder, 28, 0.009, 5, false), this.materials.chrome);
      this.group.add(shoulderLine);

      for (const z of [0.34, -0.34]) {
        const seam = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * (width * 0.46 + 0.008), groundClearance + height * 0.10, z),
          new THREE.Vector3(side * (width * 0.46 + 0.008), groundClearance + height * 0.23, z + 0.025),
          new THREE.Vector3(side * (width * 0.46 + 0.008), groundClearance + height * 0.34, z),
        ]);
        const seamLine = new THREE.Mesh(new THREE.TubeGeometry(seam, 10, 0.006, 4, false), this.materials.trim);
        this.group.add(seamLine);
      }
    }

    // Dark pillars and a subtle roof surround make the glazed cabin read as a real cabin.
    const roofRail = new THREE.Mesh(new THREE.BoxGeometry(cabinWidth * 0.9, 0.035, cabinLength * 0.72), this.materials.trim);
    roofRail.position.set(0, cabinBaseY + cabinHeight + 0.015, cabinZOffset);
    this.group.add(roofRail);
    for (const side of [-1, 1]) {
      for (const z of [-0.31, 0.02, 0.31]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.035, cabinHeight * 0.75, 0.045), this.materials.trim);
        pillar.position.set(side * (cabinWidth * 0.48), cabinBaseY + cabinHeight * 0.52, cabinZOffset + cabinLength * z);
        if (z > 0.2) pillar.rotation.x = -0.42;
        if (z < -0.2) pillar.rotation.x = 0.48;
        this.group.add(pillar);
      }
    }

    // ── 7. Glass Windows (Windshield with spiderweb shader support) ──
    // Windshield
    const wsShape = new THREE.Shape();
    wsShape.moveTo(-cabinWidth * 0.42, -cabinHeight * 0.38);
    wsShape.lineTo(cabinWidth * 0.42, -cabinHeight * 0.38);
    wsShape.lineTo(cabinWidth * 0.34, cabinHeight * 0.38);
    wsShape.lineTo(-cabinWidth * 0.34, cabinHeight * 0.38);
    wsShape.closePath();
    const wsGeo = new THREE.ShapeGeometry(wsShape, 12);
    const wsMesh = new THREE.Mesh(wsGeo, this.materials.windshield);
    wsMesh.rotation.x = -Math.PI / 4.2;
    wsMesh.position.set(0, cabinBaseY + cabinHeight * 0.68, cabinZOffset + cabinLength * 0.40);
    this.registerPart(wsMesh, "glass");

    // Rear Window
    const rwGeo = new THREE.ShapeGeometry(wsShape, 12);
    const rwMesh = new THREE.Mesh(rwGeo, this.materials.glass);
    rwMesh.rotation.x = isSuv ? Math.PI / 10 : Math.PI / 3.8;
    rwMesh.rotation.y = Math.PI;
    rwMesh.position.set(0, cabinBaseY + cabinHeight * 0.68, cabinZOffset - cabinLength * 0.41);
    this.registerPart(rwMesh, "glass");

    // Side Windows Left & Right
    const swGeo = this.createSideGlassGeometry(cabinLength * 0.72, cabinHeight * 0.56);
    const swLeft = new THREE.Mesh(swGeo, this.materials.glass);
    swLeft.rotation.y = -Math.PI / 2;
    swLeft.position.set(-cabinWidth * 0.501, cabinBaseY + cabinHeight * 0.2, cabinZOffset);
    this.registerPart(swLeft, "glass");

    const swRight = new THREE.Mesh(swGeo, this.materials.glass);
    swRight.rotation.y = Math.PI / 2;
    swRight.position.set(cabinWidth * 0.501, cabinBaseY + cabinHeight * 0.2, cabinZOffset);
    this.registerPart(swRight, "glass");

    // Quiet interior silhouettes give the tinted glass depth in close views.
    const dashboard = new THREE.Mesh(new THREE.BoxGeometry(cabinWidth * 0.76, 0.12, 0.28), this.materials.interior);
    dashboard.position.set(0, cabinBaseY + cabinHeight * 0.28, cabinZOffset + cabinLength * 0.28);
    this.group.add(dashboard);
    for (const side of [-1, 1]) {
      const seatX = side * cabinWidth * 0.22;
      const frontSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.4), this.materials.interior);
      frontSeat.position.set(seatX, cabinBaseY + cabinHeight * 0.13, cabinZOffset + cabinLength * 0.02);
      this.group.add(frontSeat);
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.12), this.materials.interior);
      backrest.position.set(seatX, cabinBaseY + cabinHeight * 0.31, cabinZOffset - cabinLength * 0.08);
      backrest.rotation.x = -0.08;
      this.group.add(backrest);
      const rearSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.35), this.materials.interior);
      rearSeat.position.set(seatX, cabinBaseY + cabinHeight * 0.13, cabinZOffset - cabinLength * 0.31);
      this.group.add(rearSeat);
    }

    // ── 8. Headlamps & Taillights (Emissive LED Bars) ──
    const hlGeo = new THREE.BoxGeometry(0.38, 0.095, 0.07);
    const hlLeft = new THREE.Mesh(hlGeo, this.materials.headlampLeft);
    hlLeft.position.set(-width * 0.36, groundClearance + height * 0.36, length * 0.46);
    this.group.add(hlLeft);

    const hlRight = new THREE.Mesh(hlGeo, this.materials.headlampRight);
    hlRight.position.set(width * 0.36, groundClearance + height * 0.36, length * 0.46);
    this.group.add(hlRight);

    // Separate dark lamp housings and lower fog lamps add depth around the bright lenses.
    for (const side of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.16, 0.045), this.materials.trim);
      housing.position.set(side * width * 0.36, groundClearance + height * 0.36, length * 0.465);
      this.group.add(housing);
      const fog = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), this.materials.headlampLeft);
      fog.position.set(side * width * 0.37, groundClearance + height * 0.13, length * 0.49);
      this.group.add(fog);
    }

    const tlGeo = new THREE.BoxGeometry(0.38, 0.09, 0.12);
    const tlLeft = new THREE.Mesh(tlGeo, this.materials.taillampLeft);
    tlLeft.position.set(-width * 0.36, groundClearance + height * 0.38, -length * 0.46);
    this.group.add(tlLeft);

    const tlRight = new THREE.Mesh(tlGeo, this.materials.taillampRight);
    tlRight.position.set(width * 0.36, groundClearance + height * 0.38, -length * 0.46);
    this.group.add(tlRight);

    // Subtle rear plate recess and dual exhaust outlets finish the front/rear silhouette.
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.018), this.materials.chrome);
    plate.position.set(0, groundClearance + height * 0.21, -length * 0.482);
    this.group.add(plate);
    for (const side of [-1, 1]) {
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 12), this.materials.chrome);
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.set(side * width * 0.31, groundClearance * 0.38, -length * 0.5);
      this.group.add(exhaust);
    }

    // ── 9. Wheels & Suspension Assemblies (Blowout & Camber support) ──
    const wheelThickness = isSuv ? 0.28 : isCoupe ? 0.32 : 0.26;

    const wheelConfigs: { key: "frontLeft" | "frontRight" | "rearLeft" | "rearRight"; x: number; z: number }[] = [
      { key: "frontLeft", x: -wheelTrack, z: wheelbase },
      { key: "frontRight", x: wheelTrack, z: wheelbase },
      { key: "rearLeft", x: -wheelTrack, z: -wheelbase },
      { key: "rearRight", x: wheelTrack, z: -wheelbase },
    ];

    this.wheelAssemblies = [];
    // Molded arches visually frame each wheel and cover the blunt edge where
    // the lower body meets the tire, without interfering with impact deformation.
    const archGeo = new THREE.TorusGeometry(wheelRadius + 0.045, 0.035, 8, 36, Math.PI);
    wheelConfigs.forEach((wc) => {
      const arch = new THREE.Mesh(archGeo, this.materials.trim);
      arch.rotation.y = Math.PI / 2;
      arch.position.set(Math.sign(wc.x) * width * 0.49, wheelRadius + 0.02, wc.z);
      arch.castShadow = true;
      this.group.add(arch);
    });
    wheelConfigs.forEach((wc) => {
      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(wc.x, wheelRadius, wc.z);

      // Rubber Tire
      const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelThickness, 24);
      const tireMesh = new THREE.Mesh(tireGeo, this.materials.tire);
      tireMesh.rotation.z = Math.PI / 2;
      tireMesh.castShadow = true;
      wheelGroup.add(tireMesh);

      // Alloy Rim
      const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, wheelThickness * 1.02, 16);
      const rimMesh = new THREE.Mesh(rimGeo, this.materials.rim);
      rimMesh.rotation.z = Math.PI / 2;
      rimMesh.castShadow = true;
      wheelGroup.add(rimMesh);

      // Machined hub, center cap and five spoke pairs make the wheels read clearly at scene scale.
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(wheelRadius * 0.16, wheelRadius * 0.16, wheelThickness * 1.08, 20), this.materials.chrome);
      hub.rotation.z = Math.PI / 2;
      wheelGroup.add(hub);
      const spokeGeo = new THREE.BoxGeometry(wheelThickness * 1.12, wheelRadius * 0.1, wheelRadius * 0.62);
      for (let spoke = 0; spoke < 5; spoke++) {
        const spokeGroup = new THREE.Group();
        spokeGroup.rotation.x = (spoke / 5) * Math.PI * 2;
        const spokeMesh = new THREE.Mesh(spokeGeo, this.materials.chrome);
        spokeMesh.position.y = wheelRadius * 0.36;
        spokeGroup.add(spokeMesh);
        wheelGroup.add(spokeGroup);
      }

      // Five exposed lug nuts around each hub add a scale cue and machined detail.
      for (let lug = 0; lug < 5; lug++) {
        const angle = (lug / 5) * Math.PI * 2;
        const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.025, 8), this.materials.chrome);
        nut.rotation.z = Math.PI / 2;
        nut.position.set(
          Math.sign(wc.x) * wheelThickness * 0.54,
          Math.cos(angle) * wheelRadius * 0.43,
          Math.sin(angle) * wheelRadius * 0.43,
        );
        wheelGroup.add(nut);
      }

      // Fine circumferential sidewall rings and tread blocks stay subtle but visible in close views.
      for (const ringRadius of [wheelRadius * 0.91, wheelRadius * 0.98]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.012, 5, 32), this.materials.trim);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = (wc.x < 0 ? -1 : 1) * wheelThickness * 0.48;
        wheelGroup.add(ring);
      }

      // Disc Brake
      const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.52, wheelRadius * 0.52, 0.04, 16);
      const discMesh = new THREE.Mesh(discGeo, this.materials.brakeDisc);
      discMesh.rotation.z = Math.PI / 2;
      wheelGroup.add(discMesh);

      // Caliper
      const calGeo = new THREE.BoxGeometry(0.08, wheelRadius * 0.28, 0.12);
      const calMesh = new THREE.Mesh(calGeo, this.materials.brakeCaliper);
      calMesh.position.set(wc.x > 0 ? -0.06 : 0.06, wheelRadius * 0.2, 0);
      wheelGroup.add(calMesh);

      this.group.add(wheelGroup);

      this.wheelAssemblies.push({
        cornerKey: wc.key,
        group: wheelGroup,
        tireMesh,
        rimMesh,
        originalGroupPos: wheelGroup.position.clone(),
        originalGroupRot: wheelGroup.rotation.clone(),
      });
    });

    // ── 10. Airbags (Driver Steering Wheel & Front Passenger Dash) ──
    const airbagGeo = new THREE.SphereGeometry(0.24, 16, 12);
    airbagGeo.scale(1.2, 0.8, 0.7);

    const driverAirbag = new THREE.Mesh(airbagGeo, this.materials.airbag);
    driverAirbag.position.set(-0.35, groundClearance + height * 0.55, 0.15);
    driverAirbag.scale.setScalar(0.001);
    this.group.add(driverAirbag);
    this.driverAirbag = driverAirbag;

    const passengerAirbag = new THREE.Mesh(airbagGeo.clone(), this.materials.airbag);
    passengerAirbag.position.set(0.35, groundClearance + height * 0.58, 0.35);
    passengerAirbag.scale.setScalar(0.001);
    this.group.add(passengerAirbag);
    this.passengerAirbag = passengerAirbag;

    // ── 11. Underbody Fluid Leak Decal ──
    const puddleGeo = new THREE.PlaneGeometry(2.4, 2.4);
    const puddleMesh = new THREE.Mesh(puddleGeo, this.materials.fluidPuddle);
    puddleMesh.rotation.x = -Math.PI / 2;
    puddleMesh.position.set(0, 0.006, length * 0.25);
    this.group.add(puddleMesh);
    this.fluidPuddleMesh = puddleMesh;

    // ── 12. Underbody Chassis Structure ──
    const chassisGeo = new THREE.BoxGeometry(width * 0.9, 0.1, length * 0.9);
    const chassisMesh = new THREE.Mesh(chassisGeo, this.materials.trim);
    chassisMesh.position.set(0, groundClearance * 0.8, 0);
    this.group.add(chassisMesh);
  }

  public setPaintColor(color: PaintColorKey) {
    this.paintColor = color;
    this.materials.paint.color.set(PAINT_COLORS[color].hex);
  }

  public setRenderMode(mode: RenderMode) {
    this.renderMode = mode;

    this.parts.forEach((p) => {
      if (mode === "wireframe") {
        p.mesh.material = new THREE.MeshStandardMaterial({
          color: new THREE.Color("#00E5FF"),
          wireframe: true,
        });
      } else if (mode === "xray") {
        p.mesh.material = this.materials.xrayChassis;
      } else if (mode === "heatmap") {
        p.mesh.material = new THREE.MeshStandardMaterial({
          vertexColors: true,
          metalness: 0.3,
          roughness: 0.4,
        });
      } else {
        // PBR mode
        if (p.partType === "glass") {
          p.mesh.material = this.materials.glass;
        } else if (p.partType === "bumper") {
          p.mesh.material = this.materials.trim;
        } else {
          p.mesh.material = this.materials.paint;
        }
      }
    });
  }

  public applyDamage(
    damage: DamageConfig,
    progress: number = 1.0,
    severityMultiplier: number = 1.0,
    wheelSpin: number = 0,
  ) {
    const effectiveProgress = progress;
    const sevMult = severityMultiplier;

    // 1. Deform all mesh geometries
    this.parts.forEach((part) => {
      _partInverseRotation.setFromEuler(part.originalTransform.rot).invert();
      _partImpactCenter
        .copy(damage.impactCenter)
        .sub(part.originalTransform.pos)
        .applyQuaternion(_partInverseRotation);
      _partImpactVector.copy(damage.impactVector).applyQuaternion(_partInverseRotation).normalize();
      deformGeometry(
        part.mesh.geometry,
        part.originalPositions,
        damage,
        effectiveProgress * sevMult,
        part.partType,
        _partImpactCenter,
        _partImpactVector,
      );

      if (this.renderMode === "heatmap") {
        applyStressHeatmap(part.mesh.geometry, damage, effectiveProgress * sevMult);
      }
    });

    // 2. Misalign / Pop panels based on impact forces
    const hoodPart = this.parts.find((p) => p.partType === "hood");
    if (hoodPart) {
      if (damage.poppedHood && effectiveProgress > 0.22 && sevMult > 0.3) {
        const p = Math.min(1.0, (effectiveProgress - 0.22) * 1.8) * sevMult;
        hoodPart.mesh.position.y = hoodPart.originalTransform.pos.y + 0.22 * p;
        hoodPart.mesh.position.z = hoodPart.originalTransform.pos.z - 0.16 * p;
        hoodPart.mesh.rotation.x = hoodPart.originalTransform.rot.x - 0.32 * p;
      } else {
        hoodPart.mesh.position.copy(hoodPart.originalTransform.pos);
        hoodPart.mesh.rotation.copy(hoodPart.originalTransform.rot);
      }
    }

    const bumperPart = this.parts.find((p) => p.partType === "bumper");
    if (bumperPart) {
      if (damage.poppedBumper && effectiveProgress > 0.25 && sevMult > 0.3) {
        const p = Math.min(1.0, (effectiveProgress - 0.25) * 1.5) * sevMult;
        bumperPart.mesh.position.y = bumperPart.originalTransform.pos.y - 0.12 * p;
        bumperPart.mesh.rotation.x = bumperPart.originalTransform.rot.x + 0.15 * p;
      } else {
        bumperPart.mesh.position.copy(bumperPart.originalTransform.pos);
        bumperPart.mesh.rotation.copy(bumperPart.originalTransform.rot);
      }
    }

    // 3. Door Separation / Ajar Hinges
    const doorParts = this.parts.filter((p) => p.partType === "door");
    doorParts.forEach((d) => {
      if (damage.doorSeparation && effectiveProgress > 0.3 && sevMult > 0.4) {
        const p = Math.min(1.0, (effectiveProgress - 0.3) * 1.4) * sevMult;
        const isLeft = d.mesh.position.x < 0;
        d.mesh.rotation.y = d.originalTransform.rot.y + (isLeft ? -0.22 : 0.22) * p;
        d.mesh.position.x = d.originalTransform.pos.x + (isLeft ? -0.08 : 0.08) * p;
      } else {
        d.mesh.position.copy(d.originalTransform.pos);
        d.mesh.rotation.copy(d.originalTransform.rot);
      }
    });

    // 4. Tire Blowout & Wheel Camber Collapse / Rolling Wheel Spin
    this.wheelAssemblies.forEach((w) => {
      const isBlown = damage.blownTires[w.cornerKey] && effectiveProgress > 0.24 && sevMult > 0.3;
      const isCollapsed = damage.collapsedSuspension[w.cornerKey] && effectiveProgress > 0.26 && sevMult > 0.4;

      if (isBlown || isCollapsed) {
        const p = Math.min(1.0, (effectiveProgress - 0.24) * 2.0) * sevMult;
        // Squash tire geometry on ground contact
        w.tireMesh.scale.set(1.0, 0.65, 1.0);
        // Drop rim closer to road
        w.group.position.y = w.originalGroupPos.y - 0.09 * p;

        // Apply severe camber tilt and toe angle
        const camberAngle = (w.group.position.x < 0 ? -0.26 : 0.26) * p;
        w.group.rotation.z = w.originalGroupRot.z + camberAngle;
        w.group.rotation.y = w.originalGroupRot.y + (w.group.position.x < 0 ? 0.18 : -0.18) * p;
      } else {
        w.tireMesh.scale.set(1.0, 1.0, 1.0);
        w.group.position.copy(w.originalGroupPos);
        w.group.rotation.copy(w.originalGroupRot);

        if (wheelSpin > 0) {
          w.tireMesh.rotation.x = -wheelSpin;
          w.rimMesh.rotation.x = -wheelSpin;
        }
      }
    });

    // 5. Airbag Deployment Pulse & Gradual Deflation
    if (this.driverAirbag && this.passengerAirbag) {
      if (damage.airbagDeployed && effectiveProgress > 0.22 && sevMult > 0.35) {
        // Fast explosion inflation at t=0.22..0.35, slow deflation after t=0.55
        let scale = 0.0;
        if (effectiveProgress < 0.35) {
          scale = ((effectiveProgress - 0.22) / 0.13) * 1.0;
        } else if (effectiveProgress < 0.65) {
          scale = 1.0;
        } else {
          scale = 1.0 - ((effectiveProgress - 0.65) / 0.35) * 0.45;
        }
        scale *= sevMult;
        this.driverAirbag.scale.setScalar(Math.max(0.001, scale));
        this.passengerAirbag.scale.setScalar(Math.max(0.001, scale * 1.15));
      } else {
        this.driverAirbag.scale.setScalar(0.001);
        this.passengerAirbag.scale.setScalar(0.001);
      }
    }

    // 6. Spiderweb Glass Cracking
    if (damage.shatteredGlass && effectiveProgress > 0.2 && sevMult > 0.35) {
      if (!this.spiderwebTex) {
        this.spiderwebTex = createSpiderwebGlassTexture();
      }
      this.materials.windshield.roughness = 0.75;
      this.materials.windshield.opacity = 0.92;
      this.materials.windshield.map = this.spiderwebTex;
      this.materials.windshield.needsUpdate = true;
    } else {
      this.materials.windshield.roughness = 0.05;
      this.materials.windshield.opacity = 0.82;
      this.materials.windshield.map = null;
      this.materials.windshield.needsUpdate = true;
    }

    // 7. Fluid Leak Puddle Spreading under Engine Bay
    if (this.fluidPuddleMesh) {
      if (damage.fluidLeak && effectiveProgress > 0.6 && sevMult > 0.3) {
        const p = Math.min(1.0, (effectiveProgress - 0.6) / 0.4);
        this.materials.fluidPuddle.opacity = p * 0.85 * sevMult;
        this.fluidPuddleMesh.scale.setScalar(0.4 + p * 0.8 * sevMult);
      } else {
        this.materials.fluidPuddle.opacity = 0.0;
      }
    }

    // 8. Broken Lights & Flickering Sparks
    if (damage.brokenLights.frontLeft && effectiveProgress > 0.18) {
      this.materials.headlampLeft.emissiveIntensity = 0.0;
      this.materials.headlampLeft.color.set("#424242");
    } else {
      this.materials.headlampLeft.emissiveIntensity = 0.75;
      this.materials.headlampLeft.color.set("#FFF6DD");
    }

    if (damage.brokenLights.frontRight && effectiveProgress > 0.18) {
      this.materials.headlampRight.emissiveIntensity = 0.0;
      this.materials.headlampRight.color.set("#424242");
    } else {
      this.materials.headlampRight.emissiveIntensity = 0.75;
      this.materials.headlampRight.color.set("#FFF6DD");
    }

    if (damage.brokenLights.rearLeft && effectiveProgress > 0.18) {
      this.materials.taillampLeft.emissiveIntensity = 0.0;
      this.materials.taillampLeft.color.set("#3E2723");
    } else {
      this.materials.taillampLeft.emissiveIntensity = 2.5;
      this.materials.taillampLeft.color.set("#FFEBEE");
    }

    if (damage.brokenLights.rearRight && effectiveProgress > 0.18) {
      this.materials.taillampRight.emissiveIntensity = 0.0;
      this.materials.taillampRight.color.set("#3E2723");
    } else {
      this.materials.taillampRight.emissiveIntensity = 2.5;
      this.materials.taillampRight.color.set("#FFEBEE");
    }

    // 9. Dynamic paint surface scratch roughness on heavy impact
    if (damage.severity === "severe" && effectiveProgress > 0.3) {
      this.materials.paint.roughness = 0.18 + 0.35 * Math.min(1.0, effectiveProgress) * sevMult;
      this.materials.paint.clearcoatRoughness = 0.08 + 0.4 * Math.min(1.0, effectiveProgress) * sevMult;
    } else if (damage.severity === "moderate" && effectiveProgress > 0.3) {
      this.materials.paint.roughness = 0.18 + 0.18 * Math.min(1.0, effectiveProgress) * sevMult;
      this.materials.paint.clearcoatRoughness = 0.08 + 0.2 * Math.min(1.0, effectiveProgress) * sevMult;
    } else {
      this.materials.paint.roughness = 0.18;
      this.materials.paint.clearcoatRoughness = 0.08;
    }
  }

  public dispose() {
    const geometries = new Set<THREE.BufferGeometry>();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) geometries.add(object.geometry);
    });
    geometries.forEach((geometry) => geometry.dispose());
    if (this.spiderwebTex) this.spiderwebTex.dispose();
    if (this.fluidTex) this.fluidTex.dispose();
    if (this.tireTex) this.tireTex.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}

/**
 * Creates a procedural high-dynamic-range studio reflection environment map.
 */
export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  // Background subtle gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, "#D6C99E");
  bgGrad.addColorStop(0.5, "#FFF8DC");
  bgGrad.addColorStop(1, "#EADDB7");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 512, 256);

  // Key Overhead Studio Softbox
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.filter = "blur(12px)";
  ctx.fillRect(160, 20, 192, 60);

  // Fill Studio Softbox (Left)
  ctx.fillStyle = "rgba(201, 177, 217, 0.75)";
  ctx.filter = "blur(18px)";
  ctx.fillRect(40, 80, 80, 100);

  // Rim Accent Softbox (Right)
  ctx.fillStyle = "rgba(244, 130, 122, 0.7)";
  ctx.filter = "blur(16px)";
  ctx.fillRect(390, 80, 90, 100);

  // Ground horizon reflection
  ctx.filter = "none";
  ctx.fillStyle = "rgba(180, 160, 120, 0.35)";
  ctx.fillRect(0, 170, 512, 86);

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;

  const envMap = pmremGenerator.fromEquirectangular(texture).texture;
  texture.dispose();
  pmremGenerator.dispose();

  return envMap;
}

/**
 * Creates a realistic soft contact ambient occlusion ground texture.
 */
export function createContactShadowTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, 256, 256);

  // Radial soft gradient under chassis
  const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 110);
  grad.addColorStop(0, "rgba(40, 30, 15, 0.85)");
  grad.addColorStop(0.4, "rgba(60, 45, 25, 0.45)");
  grad.addColorStop(0.8, "rgba(90, 70, 40, 0.12)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
