import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger);

export function VehicleSensors() {
  const containerRef = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const tl = gsap.timeline();

    tl.to(".sensor-lidar", { x: -250, opacity: 1, duration: 1, ease: "power2.out" })
      .to(".sensor-camera", { y: -200, opacity: 1, duration: 1, ease: "power2.out" }, "<0.2")
      .to(".sensor-radar", { x: 250, opacity: 1, duration: 1, ease: "power2.out" }, "<0.2");

    ScrollTrigger.create({
      trigger: containerRef.current,
      start: "top top",
      end: "+=2000",
      pin: true,
      animation: tl,
      scrub: 1,
      anticipatePin: 1,
    });
  }, { scope: containerRef });

  return (
    <section 
      ref={containerRef} 
      className="relative flex h-screen w-full flex-col items-center justify-center overflow-hidden bg-background py-10"
    >
      <div className="absolute top-10 text-center">
        <h2 className="text-3xl font-extrabold tracking-tight text-foreground">
          Advanced Sensor Array
        </h2>
        <p className="mt-2 text-sm text-muted-foreground max-w-lg mx-auto">
          Keep scrolling to explore the telemetry hardware embedded in the EDR-2600.
        </p>
      </div>

      {/* Center Layout Container for absolute positioning */}
      <div className="relative flex items-center justify-center h-[500px] w-full max-w-4xl">
        
        {/* Car SVG Vector */}
        <svg width="180" height="380" viewBox="0 0 100 200" className="z-10 drop-shadow-2xl">
          {/* Main Body */}
          <rect x="15" y="10" width="70" height="180" rx="20" fill="var(--card)" stroke="var(--border)" strokeWidth="1.5" />
          
          {/* Cockpit / Windshield */}
          <path d="M 22 55 L 78 55 L 72 85 L 28 85 Z" fill="color-mix(in oklab, var(--background) 80%, black)" stroke="var(--border)" strokeWidth="1" />
          
          {/* Rear Window */}
          <path d="M 28 145 L 72 145 L 76 125 L 24 125 Z" fill="color-mix(in oklab, var(--background) 80%, black)" stroke="var(--border)" strokeWidth="1" />
          
          {/* Headlights */}
          <rect x="20" y="12" width="12" height="6" rx="2" fill="var(--accent)" opacity="0.8" />
          <rect x="68" y="12" width="12" height="6" rx="2" fill="var(--accent)" opacity="0.8" />
          
          {/* Taillights */}
          <rect x="20" y="182" width="15" height="4" rx="1" fill="#ef4444" opacity="0.8" />
          <rect x="65" y="182" width="15" height="4" rx="1" fill="#ef4444" opacity="0.8" />
          
          {/* Wheels */}
          <rect x="10" y="30" width="6" height="24" rx="2" fill="var(--foreground)" />
          <rect x="84" y="30" width="6" height="24" rx="2" fill="var(--foreground)" />
          <rect x="10" y="140" width="6" height="24" rx="2" fill="var(--foreground)" />
          <rect x="84" y="140" width="6" height="24" rx="2" fill="var(--foreground)" />
        </svg>

        {/* LiDAR Highlight */}
        <div className="sensor-lidar absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 flex items-center z-20 pointer-events-none">
          <div className="mr-4 flex w-56 flex-col rounded-lg border border-accent/40 bg-card/90 p-4 shadow-xl backdrop-blur-md pointer-events-auto">
            <h3 className="text-sm font-bold text-accent uppercase tracking-wider">Top-Mount LiDAR</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              360° point cloud generation parsing thousands of points per second for high-precision environmental mapping up to 250m.
            </p>
          </div>
          <div className="relative flex h-5 w-5 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75"></span>
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent"></span>
          </div>
        </div>

        {/* Radar Highlight */}
        <div className="sensor-radar absolute bottom-[25%] left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 flex items-center z-20 pointer-events-none">
          <div className="relative flex h-5 w-5 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75"></span>
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary"></span>
          </div>
          <div className="ml-4 flex w-56 flex-col rounded-lg border border-primary/40 bg-card/90 p-4 shadow-xl backdrop-blur-md pointer-events-auto text-left">
            <h3 className="text-sm font-bold text-primary uppercase tracking-wider">Millimeter-Wave Radar</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Long-range doppler tracking for collision avoidance and adaptive cruise control, effective through rain and fog.
            </p>
          </div>
        </div>

        {/* Camera Highlight */}
        <div className="sensor-camera absolute top-[15%] left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-0 flex flex-col items-center z-20 pointer-events-none">
          <div className="mb-4 flex w-64 flex-col rounded-lg border border-foreground/30 bg-card/90 p-4 shadow-xl backdrop-blur-md pointer-events-auto text-center">
            <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">Stereo Vision System</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              High-FPS visual recognition processing lane markings, signs, and pedestrian tracking with deep learning inference.
            </p>
          </div>
          <div className="relative flex h-5 w-5 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-foreground opacity-50"></span>
            <span className="relative inline-flex h-2 w-2 rounded-full bg-foreground"></span>
          </div>
        </div>

      </div>
    </section>
  );
}
