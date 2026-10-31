import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { IncidentReport } from "@/lib/incident";
import type { Frame } from "@/lib/telemetry";
import type { OllamaPrediction } from "@/lib/scenarioModel";
import {
  calculateDamageConfig,
  getKineticCrashCurve,
  getForensicTimelineEvents,
  type DamageConfig,
} from "./damageEngine";
import {
  VehicleAssembly,
  createStudioEnvironment,
  createContactShadowTexture,
  type VehicleBodyStyle,
} from "./VehicleModels";
import {
  buildObstacle,
  normalizeObstacleType,
  type ObstacleType,
  type ObstacleState,
} from "./ObstacleEngine";
import {
  getCrashTestScenarios,
  type CrashTestScenario,
  type CrashTestStandard,
} from "./CrashTestScenarios";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  RotateCcw,
  Play,
  Pause,
  Layers,
  Car,
  ShieldAlert,
  Compass,
  Maximize2,
  Flame,
  Crosshair,
  Database,
} from "lucide-react";

export type SimState = "idle" | "setup" | "crash";

export interface CrashDataPayload {
  object_type?: "none" | "concrete-barrier" | "wall" | "guardrail" | "second-vehicle" | "car" | "utility-pole" | "pole" | "sign" | "curb-embankment" | "water-slick" | string;
  impact_speed?: number;
  impact_angle?: number;
  impact_zone?: string;
  severity?: "none" | "low" | "moderate" | "severe";
  delta_v?: number;
  peak_g?: number;
  vehicle_type?: VehicleBodyStyle;
  headline?: string;
  cause?: string;
  verdict?: string;
}

interface Props {
  report: IncidentReport;
  frames: Frame[];
  prediction?: OllamaPrediction | null;
  initialState?: SimState;
  autoTriggerDelayMs?: number;
  onStateChange?: (state: SimState) => void;
}

// Particle pool structures for 0-allocation high performance
interface SparkParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface GlassParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface SmokeParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * Validates incoming telemetry frames and incident report for minimum required fields.
 */
export function validateIncidentData(report?: IncidentReport | null, frames?: Frame[] | null): {
  valid: boolean;
  reason?: string;
} {
  if (!report || !frames) {
    return { valid: false, reason: "No telemetry or incident report provided" };
  }
  if (!Array.isArray(frames) || frames.length < 3) {
    return { valid: false, reason: "Insufficient telemetry frames (minimum 3 required)" };
  }
  if (report.status === "no-incident" || report.severity === "none") {
    return { valid: false, reason: "Nominal telemetry with no incident detected" };
  }
  return { valid: true };
}

export function AccidentReconstruction3D({
  report,
  frames,
  prediction = null,
  initialState,
  autoTriggerDelayMs = 1800,
  onStateChange,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);

  // Prefer the uploaded/live incident. Standard test cases are opt-in from the selector.
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);

  const allScenarios = useMemo(() => getCrashTestScenarios(), []);
  const activeScenario = useMemo(
    () => allScenarios.find((s) => s.id === selectedScenarioId) ?? null,
    [allScenarios, selectedScenarioId],
  );

  const predictionIsNegative = prediction && /\b(no imminent|no incident|normal driving|no crash|no collision)\b/i.test(prediction.prediction);
  const useForecastScene = !activeScenario && report.status !== "incident" && Boolean(
    prediction &&
    prediction.confidence >= 60 &&
    !predictionIsNegative &&
    // A risk forecast has no measured impact pulse. Only construct a crash scene
    // when the model has an actual bounded collision estimate to visualize.
    prediction.scene.deltaVKmh > 0 &&
    (prediction.scene.obstacleType !== "none" || prediction.scene.severity === "moderate" || prediction.scene.severity === "severe"),
  );

  // Active Report & Frames (driven by selected scenario or incoming props)
  const activeReport = useMemo<IncidentReport>(() => {
    if (activeScenario) {
      return {
        ...report,
        id: activeScenario.id,
        headline: activeScenario.title,
        status: "incident",
        severity: activeScenario.expectedSeverity,
        cause: activeScenario.description,
        verdict: activeScenario.tag,
        peakG: activeScenario.expectedPeakG,
        deltaV: activeScenario.expectedDeltaV,
        approachSpeed: activeScenario.impactSpeedKmh,
        impactSpeed: activeScenario.impactSpeedKmh,
      };
    }
    if (useForecastScene && prediction) {
      return {
        ...report,
        status: "incident",
        severity: prediction.scene.severity,
        classificationLabel: "OLLAMA FORECAST · SIMULATED PREVIEW",
        headline: prediction.prediction,
        verdict: `Local Ollama predicts a ${prediction.scene.severity} ${prediction.scene.impactZone.replaceAll("-", " ")} event at approximately ${prediction.scene.impactSpeedKmh.toFixed(0)} km/h. This is a forecast preview, not a recorded collision.`,
        cause: `Predicted scene obstacle: ${prediction.scene.obstacleType.replaceAll("-", " ")}. ${prediction.uncertainty}`,
        deltaV: prediction.scene.deltaVKmh,
        impactSpeed: prediction.scene.impactSpeedKmh,
        confidence: prediction.confidence,
      };
    }
    return report;
  }, [activeScenario, prediction, report, useForecastScene]);

  const activeFrames = useMemo<Frame[]>(() => {
    if (activeScenario) {
      return activeScenario.frames;
    }
    return frames;
  }, [activeScenario, frames]);

  // Validate incoming data
  const dataValidation = useMemo(() => validateIncidentData(activeReport, activeFrames), [activeReport, activeFrames]);

  // Three-state machine: "idle" (blank) -> "setup" (pre-impact) -> "crash" (collision)
  const [simState, setSimState] = useState<SimState>(() => {
    if (initialState) return initialState;
    return "crash";
  });

  // Restart when incident identity changes, not on every incoming sensor sample.
  const incidentKey = `${selectedScenarioId ?? "telemetry"}|${activeReport.status}|${activeReport.headline}|${activeReport.severity}|${useForecastScene ? `${prediction?.scene.obstacleType}:${prediction?.scene.impactZone}` : ""}`;
  const lastIncidentKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastIncidentKeyRef.current !== incidentKey) {
      lastIncidentKeyRef.current = incidentKey;
      const hasIncident = activeReport.status === "incident" && (activeReport.severity === "moderate" || activeReport.severity === "severe");
      setSimState(hasIncident ? "crash" : "setup");
      setPlaybackProgress(0.0);
      setIsPlaying(hasIncident);
      progressRef.current = 0.0;
      isPlayingRef.current = hasIncident;
    }
  }, [activeReport.headline, activeReport.severity, activeReport.status, incidentKey]);

  useEffect(() => {
    onStateChange?.(simState);
  }, [simState, onStateChange]);

  // Auto-detect default obstacle type from incident headline or report metadata
  const initialObstacleType: ObstacleType = useMemo(() => {
    if (activeScenario) return activeScenario.obstacleType;
    if (useForecastScene && prediction) return prediction.scene.obstacleType;
    const text = (activeReport.headline + " " + activeReport.cause + " " + activeReport.verdict).toLowerCase();
    return normalizeObstacleType(text);
  }, [activeScenario, activeReport, prediction, useForecastScene]);

  // User Interactive State
  const [vehicleStyle, setVehicleStyle] = useState<VehicleBodyStyle>(() => activeScenario?.vehicleStyle ?? "sedan");
  const paintColor = "crimson";
  const renderMode = "pbr" as const;
  const [obstacleType, setObstacleType] = useState<ObstacleType>(initialObstacleType);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  // A reconstruction should complete once and hold its final damaged state so the
  // impact and aftermath can be inspected without an abrupt reset to the approach.
  const isLooping = false;
  const [playbackProgress, setPlaybackProgress] = useState<number>(0.0);
  const playbackSpeed = 0.35;
  const showImpactVector = true;
  const showDebrisParticles = true;
  const cameraShakeEnabled = true;
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cameraView, setCameraView] = useState<"setup" | "impact" | "iso" | "front" | "side" | "top">("iso");
  const [webglSupported, setWebglSupported] = useState<boolean>(true);

  // Sync obstacle type and vehicle when active scenario changes
  useEffect(() => {
    if (activeScenario) {
      setObstacleType(activeScenario.obstacleType);
      setVehicleStyle(activeScenario.vehicleStyle);
    } else {
      setObstacleType(initialObstacleType);
    }
  }, [activeScenario, initialObstacleType]);

  const handleSelectScenario = useCallback((scenario: CrashTestScenario) => {
    setSelectedScenarioId(scenario.id);
    setObstacleType(scenario.obstacleType);
    setVehicleStyle(scenario.vehicleStyle);
    setSimState("crash");
    setPlaybackProgress(0.0);
    setIsPlaying(true);
    progressRef.current = 0.0;
    isPlayingRef.current = true;
    setTimeout(() => {
      setCameraPreset(scenario.impactZone.startsWith("side") || scenario.standard === "Rollover" ? "side" : "iso");
    }, 40);
  }, []);

  // Compute Damage Configuration dynamically based on crash records
  const damageConfig: DamageConfig = useMemo(
      () => calculateDamageConfig(
      activeReport,
      activeFrames,
      useForecastScene && prediction ? { impactZone: prediction.scene.impactZone, peakGForce: prediction.scene.peakGForce } : undefined,
    ),
    [activeReport, activeFrames, prediction, useForecastScene],
  );
  const damageSceneKey = `${damageConfig.impactZone}:${damageConfig.severity}`;

  // Chronological timeline events
  const timelineEvents = useMemo(
    () => getForensicTimelineEvents(playbackProgress, damageConfig),
    [playbackProgress, damageConfig],
  );

  // Three.js References
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const vehicleAssemblyRef = useRef<VehicleAssembly | null>(null);
  const obstacleStateRef = useRef<ObstacleState | null>(null);
  const impactArrowRef = useRef<THREE.Group | null>(null);
  const sparksMeshRef = useRef<THREE.Points | null>(null);
  const glassMeshRef = useRef<THREE.Points | null>(null);
  const smokeMeshRef = useRef<THREE.Points | null>(null);
  const skidMarksRef = useRef<THREE.Group | null>(null);
  const contactPlaneRef = useRef<THREE.Mesh | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const envMapRef = useRef<THREE.Texture | null>(null);
  const contactShadowTexRef = useRef<THREE.Texture | null>(null);

  // Lifecycle & Performance Optimization Refs
  const isIntersectingRef = useRef<boolean>(true);
  const isTabVisibleRef = useRef<boolean>(true);
  const lastUiUpdateRef = useRef<number>(0);

  // Pre-allocated Particle Pools
  const MAX_SPARKS = 120;
  const MAX_GLASS = 50;
  const MAX_SMOKE = 50;
  const sparksPool = useRef<SparkParticle[]>([]);
  const glassPool = useRef<GlassParticle[]>([]);
  const smokePool = useRef<SmokeParticle[]>([]);

  // Animation Progress tracking in ref for RAF loop
  const progressRef = useRef<number>(0.0);
  const isPlayingRef = useRef<boolean>(true);
  const isLoopingRef = useRef<boolean>(true);
  const playbackSpeedRef = useRef<number>(0.5);
  const simStateRef = useRef<SimState>("crash");
  const baseCameraPosRef = useRef<THREE.Vector3>(new THREE.Vector3(4.5, 2.8, 5.2));

  // Live refs for values read inside the RAF loop to avoid stale closures
  const damageConfigRef = useRef<DamageConfig>(damageConfig);
  const obstacleTypeRef = useRef<ObstacleType>(obstacleType);
  const cameraShakeEnabledRef = useRef<boolean>(true);
  const showDebrisParticlesRef = useRef<boolean>(true);

  useEffect(() => {
    progressRef.current = playbackProgress;
  }, [playbackProgress]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isLoopingRef.current = isLooping;
  }, [isLooping]);

  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
  }, [playbackSpeed]);

  useEffect(() => {
    simStateRef.current = simState;
  }, [simState]);

  // Keep live refs in sync so RAF always uses current values without stale closures
  useEffect(() => {
    damageConfigRef.current = damageConfig;
  }, [damageConfig]);

  useEffect(() => {
    obstacleTypeRef.current = obstacleType;
  }, [obstacleType]);

  useEffect(() => {
    cameraShakeEnabledRef.current = cameraShakeEnabled;
  }, [cameraShakeEnabled]);

  useEffect(() => {
    showDebrisParticlesRef.current = showDebrisParticles;
  }, [showDebrisParticles]);

  // ── Camera Preset Positions ─────────────────────────────────────────
  const setCameraPreset = useCallback(
    (preset: "iso" | "impact" | "front" | "side" | "rear" | "top" | "setup") => {
      if (preset !== "rear") setCameraView(preset);
      if (!cameraRef.current || !controlsRef.current) return;
      const camera = cameraRef.current;
      const controls = controlsRef.current;

      controls.target.set(0, 0.5, 0);

      switch (preset) {
        case "setup":
          camera.position.set(5.2, 3.2, 5.8);
          break;
        case "iso":
          camera.position.set(4.5, 2.8, 5.2);
          break;
        case "impact": {
          const c = damageConfig.impactCenter;
          controls.target.copy(c);
          camera.position.set(c.x * 2.2 + 1.8, c.y + 1.2, c.z * 1.6 + 2.4);
          break;
        }
        case "front":
          camera.position.set(0, 1.2, 5.8);
          break;
        case "side":
          camera.position.set(damageConfig.impactZone.includes("left") ? -5.8 : 5.8, 1.2, 0);
          break;
        case "rear":
          camera.position.set(0, 1.2, -5.8);
          break;
        case "top":
          camera.position.set(0, 7.5, 0.01);
          break;
      }
      baseCameraPosRef.current.copy(camera.position);
      controls.update();
    },
    [damageConfig],
  );

  // ── Initialize Three.js Scene ────────────────────────────────────────
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. WebGL Support Test
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!gl) {
        setWebglSupported(false);
        return;
      }
    } catch {
      setWebglSupported(false);
      return;
    }

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 520;

    // 2. Scene & Background
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#171b18");
    scene.fog = new THREE.FogExp2("#171b18", 0.035);
    sceneRef.current = scene;

    // 3. Camera
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(5.2, 3.2, 5.8);
    baseCameraPosRef.current.copy(camera.position);
    cameraRef.current = camera;

    // 4. Renderer with antialiasing and tone mapping
    const renderer = new THREE.WebGLRenderer({
      // Keep edge smoothing but cap device pixel work for a much lighter scene.
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setSize(width, height);
    // 1.25x keeps the vehicle crisp while avoiding the large fill-rate cost of
    // rendering a high-DPI canvas at native resolution.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // WebGL Context Loss Recovery
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      console.warn("[Three.js] WebGL Context Lost. Pausing rendering until restoration.");
    };

    const handleContextRestored = () => {
      console.info("[Three.js] WebGL Context Restored. Resuming render loop.");
    };

    const canvasEl = renderer.domElement;
    canvasEl.addEventListener("webglcontextlost", handleContextLost, false);
    canvasEl.addEventListener("webglcontextrestored", handleContextRestored, false);

    // 5. Studio Environment Reflection Map
    const envMap = createStudioEnvironment(renderer);
    scene.environment = envMap;
    envMapRef.current = envMap;

    // 6. OrbitControls with smooth damping
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.0;
    controls.maxDistance = 15.0;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.target.set(0, 0.5, 0);
    controlsRef.current = controls;

    // 7. Lighting Rig (Studio Key, Fill, Rim, Ambient)
    const ambientLight = new THREE.AmbientLight("#FFFFFF", 1.1);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight("#FFFFFF", 2.4);
    dirLight.position.set(5, 9, 6);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 512;
    dirLight.shadow.mapSize.height = 512;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 20;
    dirLight.shadow.camera.left = -4.5;
    dirLight.shadow.camera.right = 4.5;
    dirLight.shadow.camera.top = 4.5;
    dirLight.shadow.camera.bottom = -4.5;
    dirLight.shadow.bias = -0.0002;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight("#C9B1D9", 0.9);
    fillLight.position.set(-6, 5, -5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight("#F4827A", 1.2);
    rimLight.position.set(0, 3.5, -7);
    scene.add(rimLight);

    // 8. Ground Grid & Contact Shadow Plane
    const grid = new THREE.GridHelper(26, 26, "#657746", "#303832");
    grid.position.y = 0;
    scene.add(grid);

    // Soft Ambient Contact Shadow Under Vehicle
    const contactShadowTex = createContactShadowTexture();
    contactShadowTexRef.current = contactShadowTex;

    const contactPlaneGeo = new THREE.PlaneGeometry(5.4, 3.4);
    const contactPlaneMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const contactPlane = new THREE.Mesh(contactPlaneGeo, contactPlaneMat);
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.set(0, 0.005, 0);
    scene.add(contactPlane);
    contactPlaneRef.current = contactPlane;

    // 9. Particle Systems (Sparks, Glass, Smoke)
    // A. Sparks Pool
    sparksPool.current = [];
    const sparkPositions = new Float32Array(MAX_SPARKS * 3);
    const sparkColors = new Float32Array(MAX_SPARKS * 3);
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
    sparkGeo.setAttribute("color", new THREE.BufferAttribute(sparkColors, 3));

    const sparkMat = new THREE.PointsMaterial({
      size: 0.09,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
    });
    const sparksMesh = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparksMesh);
    sparksMeshRef.current = sparksMesh;

    for (let i = 0; i < MAX_SPARKS; i++) {
      sparksPool.current.push({
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.0,
      });
    }

    // B. Glass Shards Pool
    glassPool.current = [];
    const glassPositions = new Float32Array(MAX_GLASS * 3);
    const glassGeo = new THREE.BufferGeometry();
    glassGeo.setAttribute("position", new THREE.BufferAttribute(glassPositions, 3));

    const glassMat = new THREE.PointsMaterial({
      size: 0.07,
      color: new THREE.Color("#E0F7FA"),
      transparent: true,
      opacity: 0.85,
      blending: THREE.NormalBlending,
    });
    const glassMesh = new THREE.Points(glassGeo, glassMat);
    scene.add(glassMesh);
    glassMeshRef.current = glassMesh;

    for (let i = 0; i < MAX_GLASS; i++) {
      glassPool.current.push({
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.5,
      });
    }

    // C. Smoke / Steam Plume Pool
    smokePool.current = [];
    const smokePositions = new Float32Array(MAX_SMOKE * 3);
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute("position", new THREE.BufferAttribute(smokePositions, 3));

    const smokeMat = new THREE.PointsMaterial({
      size: 0.45,
      color: new THREE.Color("#D0D7DE"),
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const smokeMesh = new THREE.Points(smokeGeo, smokeMat);
    scene.add(smokeMesh);
    smokeMeshRef.current = smokeMesh;

    for (let i = 0; i < MAX_SMOKE; i++) {
      smokePool.current.push({
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 2.0,
      });
    }

    // Particle Emitter Helpers — read from live ref so switching scenarios is immediately reflected
    const emitSparks = (count: number) => {
      const dc = damageConfigRef.current;
      const center = dc.impactCenter;
      const dir = dc.impactVector;

      for (let i = 0; i < count; i++) {
        const p = sparksPool.current.find((s) => s.life <= 0);
        if (!p) break;

        p.pos.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.35));
        p.vel.set(
          -dir.x * 2.8 + (Math.random() - 0.5) * 4.0,
          Math.random() * 3.5 + 0.8,
          -dir.z * 2.8 + (Math.random() - 0.5) * 4.0,
        );
        p.life = Math.random() * 0.6 + 0.4;
        p.maxLife = p.life;
      }
    };

    const emitGlassShards = (count: number) => {
      const dc = damageConfigRef.current;
      const center = dc.impactCenter.clone().setY(1.1);
      for (let i = 0; i < count; i++) {
        const g = glassPool.current.find((item) => item.life <= 0);
        if (!g) break;

        g.pos.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5));
        g.vel.set((Math.random() - 0.5) * 3.2, Math.random() * 2.5 + 0.5, (Math.random() - 0.5) * 3.2);
        g.life = Math.random() * 0.8 + 0.5;
        g.maxLife = g.life;
      }
    };

    const emitSmoke = (count: number) => {
      const enginePos = new THREE.Vector3(0, 0.6, 1.4);
      for (let i = 0; i < count; i++) {
        const s = smokePool.current.find((item) => item.life <= 0);
        if (!s) break;

        s.pos.copy(enginePos).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4));
        s.vel.set((Math.random() - 0.5) * 0.3, Math.random() * 0.8 + 0.4, (Math.random() - 0.5) * 0.3);
        s.life = Math.random() * 1.2 + 0.8;
        s.maxLife = s.life;
      }
    };

    // 10. Render Animation Loop with Visibility / Off-screen Culling
    let lastTime = performance.now();
    let lastRenderTime = 0;
    const frameInterval = 1000 / 45;
    let sparkEmitTime = 0;
    let smokeEmitTime = 0;
    let glassEmitTime = 0;
    const animate = () => {
      // Pause expensive rendering & simulation when tab is in background or scrolled out of view
      if (!isIntersectingRef.current || !isTabVisibleRef.current) {
        animFrameRef.current = 0;
        return;
      }

      const now = performance.now();
      animFrameRef.current = requestAnimationFrame(animate);
      // A stable 45 fps cap leaves more time for telemetry/UI work while keeping
      // the slow-motion collision visually smooth on typical laptops.
      if (now - lastRenderTime < frameInterval) return;
      lastRenderTime = now;
      const delta = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      const currentState = simStateRef.current;
      const liveDamage = damageConfigRef.current;
      const liveObstacleType = obstacleTypeRef.current;

      // Always ensure 3D vehicle and contact shadow are visible
      if (contactPlaneRef.current) contactPlaneRef.current.visible = true;
      if (vehicleAssemblyRef.current) vehicleAssemblyRef.current.group.visible = true;
      if (obstacleStateRef.current) obstacleStateRef.current.group.visible = liveObstacleType !== "none";

      if (currentState === "idle") {
        if (impactArrowRef.current) impactArrowRef.current.visible = false;
        if (skidMarksRef.current) skidMarksRef.current.visible = false;
        if (sparksMeshRef.current) sparksMeshRef.current.visible = false;
        if (glassMeshRef.current) glassMeshRef.current.visible = false;
        if (smokeMeshRef.current) smokeMeshRef.current.visible = false;
      }

      // Handle Slow-Motion Collision Playback with Non-linear Kinetic Curve in "crash" state
      if (currentState === "crash" && isPlayingRef.current) {
        let nextProg = progressRef.current + delta * playbackSpeedRef.current * 0.55;
        if (nextProg >= 1.0) {
          if (isLoopingRef.current) {
            nextProg = 0.0;
          } else {
            nextProg = 1.0;
            setIsPlaying(false);
            isPlayingRef.current = false;
          }
        }
        progressRef.current = nextProg;

        // Throttle React UI updates to ~15 FPS (every 66ms) while Three.js renders at full 60 FPS
        if (now - lastUiUpdateRef.current >= 66 || nextProg >= 1.0) {
          lastUiUpdateRef.current = now;
          setPlaybackProgress(nextProg);
        }

        // Use live ref so switching scenarios immediately updates kinematics
        const kinetic = getKineticCrashCurve(nextProg, liveDamage);

        if (vehicleAssemblyRef.current) {
          vehicleAssemblyRef.current.group.position.set(kinetic.chassisPos.x, kinetic.chassisPos.y, kinetic.chassisPos.z);
          vehicleAssemblyRef.current.group.rotation.set(kinetic.chassisPitch, kinetic.chassisYaw, kinetic.chassisRoll);
          vehicleAssemblyRef.current.applyDamage(liveDamage, kinetic.deformationProgress, 1.0, kinetic.wheelSpin);
        }

        if (contactPlaneRef.current) {
          contactPlaneRef.current.position.set(kinetic.chassisPos.x, 0.005, kinetic.chassisPos.z);
          contactPlaneRef.current.rotation.z = -kinetic.chassisYaw;
        }

        if (obstacleStateRef.current) {
          obstacleStateRef.current.update(nextProg, liveDamage, 1.0);
        }

        // Camera Impact Impulse Shake — read from live ref, no stale closure
        if (cameraShakeEnabledRef.current) {
          const shake = Math.abs(kinetic.impactShakeIntensity);
          if (shake > 0.001) {
            // Drive the short impact tremor from normalized playback time so it
            // remains smooth, deterministic, and identical when replayed/scrubbed.
            const pulsePhase = nextProg * Math.PI * 28;
            camera.position.set(
              baseCameraPosRef.current.x + Math.sin(pulsePhase) * shake,
              baseCameraPosRef.current.y + Math.sin(pulsePhase * 0.72 + 0.8) * shake * 0.45,
              baseCameraPosRef.current.z + Math.cos(pulsePhase * 0.84 + 0.4) * shake * 0.3,
            );
          } else {
            camera.position.lerp(baseCameraPosRef.current, 1 - Math.exp(-delta * 10));
          }
        }

        // Staggered Particle Emitters — use live ref for up-to-date damage info
        if (liveDamage.severity !== "none" && showDebrisParticlesRef.current) {
          const isRollover = liveDamage.impactZone === "rollover" || liveDamage.impactZone === "tripped-rollover";
          const isSkid = liveDamage.impactZone.startsWith("skid") || liveDamage.impactZone === "understeer-skid";

          sparkEmitTime += delta;
          smokeEmitTime += delta;
          glassEmitTime += delta;
          if (isRollover && nextProg > 0.22 && nextProg < 0.75 && sparkEmitTime >= 0.045) {
            emitSparks(5); // Steady scrape trail through the rollover arc
            sparkEmitTime = 0;
          } else if (nextProg > 0.18 && nextProg < 0.65 && sparkEmitTime >= 0.065) {
            emitSparks(liveDamage.severity === "severe" ? 4 : 2);
            sparkEmitTime = 0;
          }

          if (isSkid && nextProg > 0.12 && nextProg < 0.85 && smokeEmitTime >= 0.085) {
            emitSmoke(3); // Continuous tire smoke while the vehicle slides
            smokeEmitTime = 0;
          } else if (liveDamage.fluidLeak && nextProg > 0.4 && smokeEmitTime >= 0.16) {
            emitSmoke(2);
            smokeEmitTime = 0;
          }

          if (liveDamage.shatteredGlass && nextProg > 0.22 && nextProg < 0.45 && glassEmitTime >= 0.055) {
            emitGlassShards(2);
            glassEmitTime = 0;
          }
          if (!isRollover && (nextProg <= 0.18 || nextProg >= 0.65)) sparkEmitTime = 0;
          if ((!isSkid && !liveDamage.fluidLeak) || nextProg <= 0.12 || nextProg >= 0.85) smokeEmitTime = 0;
          if (!liveDamage.shatteredGlass || nextProg <= 0.22 || nextProg >= 0.45) glassEmitTime = 0;
        }
      }

      if ((currentState !== "crash" || !isPlayingRef.current) && cameraShakeEnabledRef.current) {
        camera.position.lerp(baseCameraPosRef.current, 1 - Math.exp(-delta * 10));
      }

      // Update Sparks Physics
      if (sparksMeshRef.current && currentState === "crash") {
        const posAttr = sparksMeshRef.current.geometry.getAttribute("position") as THREE.BufferAttribute;
        const colAttr = sparksMeshRef.current.geometry.getAttribute("color") as THREE.BufferAttribute;
        const posArr = posAttr.array as Float32Array;
        const colArr = colAttr.array as Float32Array;

        for (let i = 0; i < MAX_SPARKS; i++) {
          const p = sparksPool.current[i]!;
          if (p.life > 0) {
            p.life -= delta;
            p.vel.y -= 9.8 * delta;
            p.pos.addScaledVector(p.vel, delta);

            if (p.pos.y < 0.02) {
              p.pos.y = 0.02;
              p.vel.y = -p.vel.y * 0.45;
              p.vel.x *= 0.7;
              p.vel.z *= 0.7;
            }

            const lifeRatio = p.life / p.maxLife;
            posArr[i * 3] = p.pos.x;
            posArr[i * 3 + 1] = p.pos.y;
            posArr[i * 3 + 2] = p.pos.z;

            colArr[i * 3] = 1.0;
            colArr[i * 3 + 1] = 0.4 + lifeRatio * 0.6;
            colArr[i * 3 + 2] = lifeRatio * 0.3;
          } else {
            posArr[i * 3 + 1] = -999;
          }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }

      // Update Glass Shards Physics
      if (glassMeshRef.current && currentState === "crash") {
        const posAttr = glassMeshRef.current.geometry.getAttribute("position") as THREE.BufferAttribute;
        const posArr = posAttr.array as Float32Array;

        for (let i = 0; i < MAX_GLASS; i++) {
          const g = glassPool.current[i]!;
          if (g.life > 0) {
            g.life -= delta;
            g.vel.y -= 9.8 * delta;
            g.pos.addScaledVector(g.vel, delta);

            if (g.pos.y < 0.02) {
              g.pos.y = 0.02;
              g.vel.y = -g.vel.y * 0.3;
              g.vel.x *= 0.5;
              g.vel.z *= 0.5;
            }

            posArr[i * 3] = g.pos.x;
            posArr[i * 3 + 1] = g.pos.y;
            posArr[i * 3 + 2] = g.pos.z;
          } else {
            posArr[i * 3 + 1] = -999;
          }
        }
        posAttr.needsUpdate = true;
      }

      // Update Smoke / Steam Plume
      if (smokeMeshRef.current && currentState === "crash") {
        const posAttr = smokeMeshRef.current.geometry.getAttribute("position") as THREE.BufferAttribute;
        const posArr = posAttr.array as Float32Array;

        for (let i = 0; i < MAX_SMOKE; i++) {
          const s = smokePool.current[i]!;
          if (s.life > 0) {
            s.life -= delta;
            s.pos.addScaledVector(s.vel, delta);

            posArr[i * 3] = s.pos.x;
            posArr[i * 3 + 1] = s.pos.y;
            posArr[i * 3 + 2] = s.pos.z;
          } else {
            posArr[i * 3 + 1] = -999;
          }
        }
        posAttr.needsUpdate = true;
      }

      // Pulse Impact Hotspot Ring in Setup and Crash states
      if (impactArrowRef.current && (currentState === "setup" || currentState === "crash")) {
        const ring = impactArrowRef.current.children[1];
        if (ring) {
          ring.scale.setScalar(1.0 + Math.sin(now * 0.005) * 0.14);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    // 11. Intersection Observer (Pause RAF when scrolled off-screen)
    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        isIntersectingRef.current = entry?.isIntersecting ?? true;
        if (isIntersectingRef.current && isTabVisibleRef.current && !animFrameRef.current) {
          lastTime = performance.now();
          animFrameRef.current = requestAnimationFrame(animate);
        }
      },
      { threshold: 0.05 },
    );
    intersectionObserver.observe(container);

    // 12. Visibility Change Listener (Pause RAF when tab hidden)
    const handleVisibilityChange = () => {
      isTabVisibleRef.current = !document.hidden;
      if (isTabVisibleRef.current && isIntersectingRef.current && !animFrameRef.current) {
        lastTime = performance.now();
        animFrameRef.current = requestAnimationFrame(animate);
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // 13. Resize Observer
    const handleResize = () => {
      if (!container || !rendererRef.current || !cameraRef.current) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      canvasEl.removeEventListener("webglcontextlost", handleContextLost);
      canvasEl.removeEventListener("webglcontextrestored", handleContextRestored);

      if (envMapRef.current) envMapRef.current.dispose();
      if (contactShadowTexRef.current) contactShadowTexRef.current.dispose();
      if (sparkGeo) sparkGeo.dispose();
      if (sparkMat) sparkMat.dispose();
      if (glassGeo) glassGeo.dispose();
      if (glassMat) glassMat.dispose();
      if (smokeGeo) smokeGeo.dispose();
      if (smokeMat) smokeMat.dispose();
      if (contactPlaneGeo) contactPlaneGeo.dispose();
      if (contactPlaneMat) contactPlaneMat.dispose();

      renderer.dispose();
      container.innerHTML = "";
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Scene is built ONCE. All dynamic values are read via refs in the RAF loop.

  // ── Build / Rebuild Dynamic Scene Entities (Vehicle, Obstacle, Vector) ─
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Cleanly dispose & remove previous entities
    if (vehicleAssemblyRef.current) {
      scene.remove(vehicleAssemblyRef.current.group);
      vehicleAssemblyRef.current.dispose();
      vehicleAssemblyRef.current = null;
    }

    if (obstacleStateRef.current) {
      scene.remove(obstacleStateRef.current.group);
      obstacleStateRef.current.dispose();
      obstacleStateRef.current = null;
    }

    if (impactArrowRef.current) {
      scene.remove(impactArrowRef.current);
      impactArrowRef.current = null;
    }

    if (skidMarksRef.current) {
      scene.remove(skidMarksRef.current);
      skidMarksRef.current = null;
    }

    // Build 3D Vehicle Assembly
    const vehicle = new VehicleAssembly(vehicleStyle, paintColor, renderMode);
    const prog = simState === "idle" || simState === "setup" ? 0.0 : playbackProgress;
    const kinetic = getKineticCrashCurve(prog, damageConfig);
    vehicle.group.position.set(kinetic.chassisPos.x, kinetic.chassisPos.y, kinetic.chassisPos.z);
    vehicle.group.rotation.set(kinetic.chassisPitch, kinetic.chassisYaw, kinetic.chassisRoll);
    vehicle.applyDamage(damageConfig, kinetic.deformationProgress, 1.0, kinetic.wheelSpin);
    vehicle.group.visible = true;
    scene.add(vehicle.group);
    vehicleAssemblyRef.current = vehicle;

    if (contactPlaneRef.current) {
      contactPlaneRef.current.position.set(kinetic.chassisPos.x, 0.005, kinetic.chassisPos.z);
      contactPlaneRef.current.rotation.z = -kinetic.chassisYaw;
    }

    // Build Obstacle
    const obstacle = buildObstacle(obstacleType, damageConfig.impactCenter, damageConfig.impactVector);
    obstacle.update(prog, damageConfig, 1.0);
    obstacle.group.visible = obstacleType !== "none";
    scene.add(obstacle.group);
    obstacleStateRef.current = obstacle;

    // 3D Impact Vector Indicator & Hotspot Ring
    const vectorGroup = new THREE.Group();
    const arrowDir = damageConfig.impactVector.clone().negate();
    const arrowOrigin = damageConfig.impactCenter.clone().addScaledVector(damageConfig.impactVector, -1.6);
    const arrowLength = 1.4;
    const arrowColor =
      damageConfig.severity === "severe"
        ? 0xe74c3c
        : damageConfig.severity === "moderate"
        ? 0xf39c12
        : 0x27ae60;

    const arrowHelper = new THREE.ArrowHelper(arrowDir, arrowOrigin, arrowLength, arrowColor, 0.35, 0.25);
    vectorGroup.add(arrowHelper);

    const ringGeo = new THREE.RingGeometry(0.15, 0.45, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: arrowColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(damageConfig.impactCenter);
    ringMesh.lookAt(damageConfig.impactCenter.clone().add(damageConfig.impactVector));
    vectorGroup.add(ringMesh);

    vectorGroup.visible = showImpactVector && simState !== "idle";
    scene.add(vectorGroup);
    impactArrowRef.current = vectorGroup;

    // Skid Mark Decals in Crash state
    if (damageConfig.severity !== "none") {
      const skidGroup = new THREE.Group();
      const zone = damageConfig.impactZone;

      const skidMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color("#1A1412"),
        transparent: true,
        opacity: damageConfig.severity === "severe" ? 0.85 : 0.55,
        depthWrite: false,
      });

      const scrapeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color("#4A4036"),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });

      if (zone === "skid-lockup") {
        // 4-wheel locked straight heavy rubber tracks
        const lockGeo = new THREE.PlaneGeometry(0.26, 6.5, 1, 8);
        const l1 = new THREE.Mesh(lockGeo, skidMat);
        l1.rotation.x = -Math.PI / 2;
        l1.position.set(-0.75, 0.008, -0.5);
        const l2 = new THREE.Mesh(lockGeo, skidMat);
        l2.rotation.x = -Math.PI / 2;
        l2.position.set(0.75, 0.008, -0.5);
        skidGroup.add(l1, l2);
      } else if (zone === "skid-spin") {
        // 360° dynamic curved sweeping spin arcs
        const arcGeo1 = new THREE.RingGeometry(1.2, 1.48, 32, 1, 0, Math.PI * 1.6);
        const arcMesh1 = new THREE.Mesh(arcGeo1, skidMat);
        arcMesh1.rotation.x = -Math.PI / 2;
        arcMesh1.position.set(0.2, 0.008, 0.2);

        const arcGeo2 = new THREE.RingGeometry(1.7, 1.95, 32, 1, Math.PI * 0.4, Math.PI * 1.5);
        const arcMesh2 = new THREE.Mesh(arcGeo2, skidMat);
        arcMesh2.rotation.x = -Math.PI / 2;
        arcMesh2.position.set(-0.3, 0.009, 0.4);

        skidGroup.add(arcMesh1, arcMesh2);
      } else if (zone === "skid-fishtail") {
        // S-shaped oscillating fishtail marks
        for (let seg = 0; seg < 6; seg++) {
          const segGeo = new THREE.PlaneGeometry(0.22, 1.1);
          const m1 = new THREE.Mesh(segGeo, skidMat);
          m1.rotation.x = -Math.PI / 2;
          const zOffset = -2.5 + seg * 0.9;
          const xOffset = Math.sin(seg * 0.9) * 0.55;
          m1.position.set(-0.75 + xOffset, 0.008, zOffset);
          m1.rotation.z = Math.cos(seg * 0.9) * 0.45;

          const m2 = new THREE.Mesh(segGeo, skidMat);
          m2.rotation.x = -Math.PI / 2;
          m2.position.set(0.75 + xOffset, 0.008, zOffset);
          m2.rotation.z = Math.cos(seg * 0.9) * 0.45;
          skidGroup.add(m1, m2);
        }
      } else if (zone === "rollover" || zone === "tripped-rollover") {
        // Roadside trip tire mark + roof metallic gouge scrape
        const tripGeo = new THREE.PlaneGeometry(0.35, 3.2);
        const tripMesh = new THREE.Mesh(tripGeo, skidMat);
        tripMesh.rotation.x = -Math.PI / 2;
        tripMesh.rotation.z = 0.28;
        tripMesh.position.set(0.65, 0.008, 0.4);

        const gougeGeo = new THREE.PlaneGeometry(0.75, 2.8);
        const gougeMesh = new THREE.Mesh(gougeGeo, scrapeMat);
        gougeMesh.rotation.x = -Math.PI / 2;
        gougeMesh.rotation.z = 0.45;
        gougeMesh.position.set(0.2, 0.009, 1.1);

        skidGroup.add(tripMesh, gougeMesh);
      } else {
        // Standard directional skid marks
        const skidGeo = new THREE.PlaneGeometry(0.24, 4.5, 1, 8);
        const skidLeft = new THREE.Mesh(skidGeo, skidMat);
        skidLeft.rotation.x = -Math.PI / 2;
        skidLeft.position.set(-0.75, 0.008, 1.2);

        const skidRight = new THREE.Mesh(skidGeo, skidMat);
        skidRight.rotation.x = -Math.PI / 2;
        skidRight.position.set(0.75, 0.008, 1.2);

        if (damageConfig.impactZone.includes("left")) {
          skidLeft.rotation.z = 0.18;
          skidRight.rotation.z = 0.18;
        } else if (damageConfig.impactZone.includes("right")) {
          skidLeft.rotation.z = -0.18;
          skidRight.rotation.z = -0.18;
        }

        skidGroup.add(skidLeft);
        skidGroup.add(skidRight);
      }

      skidGroup.visible = simState === "crash";
      scene.add(skidGroup);
      skidMarksRef.current = skidGroup;
    }
  }, [vehicleStyle, paintColor, renderMode, obstacleType, damageSceneKey, showImpactVector]);

  // Handle SimState changes (Visibility & Camera framing)
  useEffect(() => {
    if (vehicleAssemblyRef.current) {
      vehicleAssemblyRef.current.group.visible = true;
    }
    if (obstacleStateRef.current) {
      obstacleStateRef.current.group.visible = obstacleType !== "none";
    }
    if (impactArrowRef.current) {
      impactArrowRef.current.visible = showImpactVector;
    }
    if (skidMarksRef.current) {
      skidMarksRef.current.visible = simState === "crash" || playbackProgress > 0;
    }

    const updateKinematics = (prog: number) => {
      const kinetic = getKineticCrashCurve(prog, damageConfig);
      if (vehicleAssemblyRef.current) {
        vehicleAssemblyRef.current.group.position.set(kinetic.chassisPos.x, kinetic.chassisPos.y, kinetic.chassisPos.z);
        vehicleAssemblyRef.current.group.rotation.set(kinetic.chassisPitch, kinetic.chassisYaw, kinetic.chassisRoll);
        vehicleAssemblyRef.current.applyDamage(damageConfig, kinetic.deformationProgress, 1.0, kinetic.wheelSpin);
      }
      if (contactPlaneRef.current) {
        contactPlaneRef.current.position.set(kinetic.chassisPos.x, 0.005, kinetic.chassisPos.z);
        contactPlaneRef.current.rotation.z = -kinetic.chassisYaw;
      }
      if (obstacleStateRef.current) {
        obstacleStateRef.current.update(prog, damageConfig, 1.0);
      }
    };

    if (simState === "setup") {
      setCameraPreset("setup");
      setPlaybackProgress(0.0);
      progressRef.current = 0.0;
      setIsPlaying(false);
      isPlayingRef.current = false;
      updateKinematics(0.0);
    } else if (simState === "idle") {
      setPlaybackProgress(0.0);
      progressRef.current = 0.0;
      setIsPlaying(false);
      isPlayingRef.current = false;
    }
  }, [simState, damageConfig, showImpactVector, setCameraPreset]);

  // ── State Change Handlers ──────────────────────────────────────────
  const handleObstacleChange = (type: ObstacleType) => {
    setObstacleType(type);
  };

  const handleSliderScrub = (val: number) => {
    if (simState !== "crash") {
      setSimState("crash");
    }
    setIsPlaying(false);
    isPlayingRef.current = false;
    setPlaybackProgress(val);
    progressRef.current = val;
    
    const kinetic = getKineticCrashCurve(val, damageConfig);
    if (vehicleAssemblyRef.current) {
      vehicleAssemblyRef.current.group.position.set(kinetic.chassisPos.x, kinetic.chassisPos.y, kinetic.chassisPos.z);
      vehicleAssemblyRef.current.group.rotation.set(kinetic.chassisPitch, kinetic.chassisYaw, kinetic.chassisRoll);
      vehicleAssemblyRef.current.applyDamage(damageConfig, kinetic.deformationProgress, 1.0, kinetic.wheelSpin);
    }
    if (contactPlaneRef.current) {
      contactPlaneRef.current.position.set(kinetic.chassisPos.x, 0.005, kinetic.chassisPos.z);
      contactPlaneRef.current.rotation.z = -kinetic.chassisYaw;
    }
    obstacleStateRef.current?.update(val, damageConfig, 1.0);
  };

  const startCrashSimulation = () => {
    setSimState("crash");
    setPlaybackProgress(0.0);
    progressRef.current = 0.0;
    setIsPlaying(true);
    isPlayingRef.current = true;
    
    const kinetic = getKineticCrashCurve(0.0, damageConfig);
    if (vehicleAssemblyRef.current) {
      vehicleAssemblyRef.current.group.position.set(kinetic.chassisPos.x, kinetic.chassisPos.y, kinetic.chassisPos.z);
      vehicleAssemblyRef.current.group.rotation.set(kinetic.chassisPitch, kinetic.chassisYaw, kinetic.chassisRoll);
      vehicleAssemblyRef.current.applyDamage(damageConfig, 0.0, 1.0, 0);
    }
    if (contactPlaneRef.current) {
      contactPlaneRef.current.position.set(kinetic.chassisPos.x, 0.005, kinetic.chassisPos.z);
      contactPlaneRef.current.rotation.z = 0;
    }
    obstacleStateRef.current?.update(0.0, damageConfig, 1.0);
  };

  const resetToSetup = () => {
    setSimState("setup");
  };

  const resetToIdle = () => {
    setSimState("idle");
  };

  const togglePlayback = () => {
    if (simState !== "crash") {
      startCrashSimulation();
      return;
    }
    if (playbackProgress >= 1.0) {
      setPlaybackProgress(0.0);
      progressRef.current = 0.0;
      setIsPlaying(true);
      isPlayingRef.current = true;
      
      const kinetic = getKineticCrashCurve(0.0, damageConfig);
      if (vehicleAssemblyRef.current) {
        vehicleAssemblyRef.current.group.position.set(kinetic.chassisPos.x, kinetic.chassisPos.y, kinetic.chassisPos.z);
        vehicleAssemblyRef.current.group.rotation.set(kinetic.chassisPitch, kinetic.chassisYaw, kinetic.chassisRoll);
        vehicleAssemblyRef.current.applyDamage(damageConfig, 0.0, 1.0, 0);
      }
      if (contactPlaneRef.current) {
        contactPlaneRef.current.position.set(kinetic.chassisPos.x, 0.005, kinetic.chassisPos.z);
        contactPlaneRef.current.rotation.z = 0;
      }
      obstacleStateRef.current?.update(0.0, damageConfig, 1.0);
      return;
    }
    const nextPlay = !isPlaying;
    setIsPlaying(nextPlay);
    isPlayingRef.current = nextPlay;
  };

  if (!webglSupported) {
    return (
      <div className="panel flex flex-col items-center justify-center p-8 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive mb-3" />
        <h3 className="text-base font-bold text-foreground">3D Hardware Acceleration Unavailable</h3>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">
          Your browser does not have WebGL enabled. Forensic 3D incident reconstruction requires hardware-accelerated 3D graphics.
        </p>
      </div>
    );
  }

  return (
    <section className={`crash-viewer panel relative flex flex-col overflow-hidden transition-all duration-300 ${isFullscreen ? "fixed inset-4 z-50 shadow-2xl" : "mb-5"}`}>
      <header className="crash-viewer-header">
        <div className="crash-viewer-title">
          <span className="crash-viewer-mark"><Compass size={17} /></span>
          <div>
            <span className="crash-viewer-eyebrow">{useForecastScene ? "OLLAMA FORECAST · SIMULATED PREVIEW" : activeReport.status === "incident" ? "RECORDED INCIDENT RECONSTRUCTION" : "INCIDENT RECONSTRUCTION"}</span>
            <h3>{activeReport.headline}</h3>
          </div>
        </div>
        <div className="crash-viewer-actions">
          <label className="crash-scenario-select"><span>Scenario</span>
            <Select value={selectedScenarioId ?? ""} onValueChange={(value) => { const scenario = allScenarios.find((item) => item.id === value); if (scenario) handleSelectScenario(scenario); }}>
              <SelectTrigger className="crash-select-trigger"><SelectValue placeholder="Detected incident" /></SelectTrigger>
              <SelectContent className="crash-select-content" position="item-aligned" sideOffset={7}>
                {allScenarios.map((scenario) => <SelectItem className="crash-select-item" key={scenario.id} value={scenario.id}>{scenario.title}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <button onClick={() => setIsFullscreen(!isFullscreen)} className="crash-icon-action" title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}><Maximize2 size={16} /></button>
        </div>
        <div className="crash-viewer-metrics"><span>{damageConfig.impactZone.toUpperCase()} impact</span><span>{damageConfig.peakGForce.toFixed(1)}g peak</span><span>ΔV {damageConfig.deltaV.toFixed(0)} km/h</span></div>
      </header>

      {/* ── Main 3D Canvas Stage ─────────────────────────────────── */}
      <div className="relative flex-1" style={{ minHeight: isFullscreen ? "calc(100vh - 220px)" : 480 }}>
        <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

        {/* ── State 1: Blank / Idle Standby Center Overlay ─────────── */}
        {simState === "idle" && (
          <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center bg-background/60 backdrop-blur-[2px] p-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl border border-border bg-card text-muted-foreground shadow-xl mb-4">
              <Database className="h-8 w-8 text-accent animate-pulse" />
            </div>
            <h4 className="text-base font-extrabold text-foreground md:text-lg">
              3D Reconstruction Standby
            </h4>
            <p className="mt-1.5 max-w-md text-xs text-muted-foreground leading-relaxed">
              The 3D physical reconstruction engine is idle. Select a standardized crash test preset above or load vehicle telemetry to stage the pre-impact setup shot.
            </p>
            <button
              onClick={resetToSetup}
              className="mt-4 flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-xs font-bold text-accent-foreground shadow-lg hover:brightness-110 transition cursor-pointer"
            >
              <Crosshair className="h-4 w-4" />
              <span>Stage Incident Pre-Impact Setup</span>
            </button>
          </div>
        )}

        {/* ── State 2: Pre-Impact Setup Banner Overlay ────────────── */}
        {simState === "setup" && (
          <div className="pointer-events-auto absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 rounded-2xl border border-accent/40 bg-background/95 px-5 py-3.5 shadow-2xl backdrop-blur-md max-w-lg w-[90%] z-20">
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2">
                <span className="flex h-2.5 w-2.5 rounded-full bg-accent animate-ping" />
                <span className="text-xs font-black uppercase text-foreground">
                  Pre-Impact Alignment (T-0.5s)
                </span>
              </div>
              <span className="text-[11px] font-mono font-bold text-accent">
                Approach Speed: {activeReport.approachSpeed || activeReport.impactSpeed || 65} km/h
              </span>
            </div>

            <p className="text-[11px] text-muted-foreground text-center">
              Vehicle positioned on approach vector towards target {obstacleType === "none" ? "impact zone" : obstacleType.replace("-", " ")}. Click below to trigger the physical impact simulation.
            </p>

            <div className="flex items-center gap-3 mt-1 w-full justify-center">
              <button
                onClick={startCrashSimulation}
                className="flex items-center gap-2 rounded-xl bg-accent px-6 py-2.5 text-xs font-extrabold text-accent-foreground shadow-lg hover:brightness-110 transition cursor-pointer"
              >
                <Flame className="h-4 w-4" />
                <span>Simulate Collision Now</span>
              </button>
            </div>
          </div>
        )}

        {/* Essential scene controls */}
        {simState !== "idle" && (
          <div className="crash-scene-controls pointer-events-auto absolute left-4 top-4 flex flex-col gap-2">
            <label><span>Impact object</span>
              <Select value={obstacleType} onValueChange={(value) => handleObstacleChange(value as ObstacleType)}>
                <SelectTrigger className="crash-select-trigger"><SelectValue /></SelectTrigger>
                <SelectContent className="crash-select-content" position="item-aligned" sideOffset={5}>
                  <SelectItem className="crash-select-item" value="none">No object</SelectItem>
                  <SelectItem className="crash-select-item" value="concrete-barrier">Barrier / wall</SelectItem>
                  <SelectItem className="crash-select-item" value="guardrail">Guardrail</SelectItem>
                  <SelectItem className="crash-select-item" value="second-vehicle">Vehicle</SelectItem>
                  <SelectItem className="crash-select-item" value="animal">Animal</SelectItem>
                  <SelectItem className="crash-select-item" value="utility-pole">Pole</SelectItem>
                  <SelectItem className="crash-select-item" value="curb-embankment">Curb</SelectItem>
                  <SelectItem className="crash-select-item" value="water-slick">Wet surface</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label><span>View</span>
              <Select value={cameraView} onValueChange={(value) => setCameraPreset(value as "setup" | "impact" | "iso" | "front" | "side" | "top")}>
                <SelectTrigger className="crash-select-trigger"><SelectValue /></SelectTrigger>
                <SelectContent className="crash-select-content" position="item-aligned" sideOffset={5}>
                  <SelectItem className="crash-select-item" value="iso">3D view</SelectItem>
                  <SelectItem className="crash-select-item" value="impact">Impact</SelectItem>
                  <SelectItem className="crash-select-item" value="setup">Approach</SelectItem>
                  <SelectItem className="crash-select-item" value="front">Front</SelectItem>
                  <SelectItem className="crash-select-item" value="side">Side</SelectItem>
                  <SelectItem className="crash-select-item" value="top">Top</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>
        )}

        {/* Impact summary */}
        {simState !== "idle" && (
          <div className="crash-damage-card pointer-events-auto absolute right-4 top-4 max-w-[250px] rounded-2xl border border-border/80 bg-background/90 p-3.5 shadow-xl backdrop-blur-md text-xs">
              <div className="flex items-center justify-between border-b border-border/70 pb-2">
                <span className="label-xs font-bold text-foreground/80">Damage Summary</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                    damageConfig.severity === "severe"
                      ? "bg-destructive/15 text-destructive"
                      : damageConfig.severity === "moderate"
                      ? "bg-warn/15 text-warn"
                      : "bg-ok/15 text-ok"
                  }`}
                >
                  {damageConfig.severity}
                </span>
              </div>

              <div className="mt-2.5 space-y-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-foreground/70 font-semibold">Crush Depth</span>
                  <span className="font-mono font-bold text-foreground">
                    {(damageConfig.maxPenetrationDepth * playbackProgress * 100).toFixed(1)} cm
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-foreground/70 font-semibold">Structural Integrity</span>
                  <span className="font-mono font-bold text-accent">
                    {Math.max(8, Math.round(damageConfig.structuralIntegrityPct))}%
                  </span>
                </div>

                {/* Forensic Status Tags */}
                <div className="mt-2 flex flex-wrap gap-1 pt-1.5 border-t border-border/60 text-[9px] font-bold font-mono">
                  {damageConfig.poppedHood && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-accent">HOOD BUCKLE</span>}
                  {damageConfig.airbagDeployed && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-accent">AIRBAG FIRED</span>}
                  {damageConfig.shatteredGlass && <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-destructive">GLASS CRACK</span>}
                  {damageConfig.fluidLeak && <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-destructive">OIL/COOLANT</span>}
                </div>
              </div>
          </div>
        )}

      </div>

      <div className="crash-timeline-bar">
        <div className="crash-timeline-controls">
          <button onClick={togglePlayback} className="crash-primary-action">
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            {isPlaying ? "Pause" : playbackProgress >= 1 ? "Replay" : "Play"}
          </button>
          <button onClick={resetToSetup} className="crash-icon-action" title="Reset scene"><RotateCcw size={15} /></button>
          <span className="crash-time-label">{playbackProgress === 0 ? "PRE-IMPACT" : `T+${(playbackProgress * 300).toFixed(0)} ms`}</span>
        </div>
        <input aria-label="Crash timeline" type="range" min={0} max={1} step={0.01} value={playbackProgress} onChange={(e) => handleSliderScrub(parseFloat(e.target.value))} />
        <span className="crash-progress-value">{(playbackProgress * 100).toFixed(0)}%</span>
        <span className="crash-current-event">{timelineEvents.filter((event) => event.active).slice(-1)[0]?.label ?? "Ready to simulate"}</span>
      </div>
    </section>
  );
}
