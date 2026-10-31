import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import type { LogEvent } from "@/lib/telemetry";

gsap.registerPlugin(ScrollTrigger);

export function IncidentTimeline({ events }: { events: LogEvent[] }) {
  const containerRef = useRef<HTMLDivElement>(null);

  // If no events exist, provide a synthetic sample sequence to demonstrate the animation
  const displayEvents: LogEvent[] = events.length > 0 ? events : [
    { id: 1, t: -5.0, level: "info", code: "SYS_READY", message: "Telemetry systems initialized and recording." },
    { id: 2, t: -3.2, level: "warn", code: "BRK_TEMP", message: "Brake temperatures exceeding optimal threshold." },
    { id: 3, t: -1.5, level: "warn", code: "TRC_LOSS", message: "Traction control engaged: rear axle slip detected." },
    { id: 4, t: -0.2, level: "critical", code: "BRK_FAIL", message: "Hydraulic pressure loss in primary brake circuit." },
    { id: 5, t: 0.0, level: "critical", code: "IMU_COLLISION", message: "Lateral G-force peak 1.8g. Collision event registered." },
  ];

  useGSAP(() => {
    // 1. Animate the vertical line drawing down as we scroll
    gsap.fromTo(
      ".timeline-line-progress",
      { scaleY: 0 },
      {
        scaleY: 1,
        ease: "none",
        scrollTrigger: {
          trigger: containerRef.current,
          start: "top center",
          end: "bottom center",
          scrub: true,
        },
      }
    );

    // 2. Animate each card sliding in when they enter viewport
    gsap.utils.toArray<HTMLElement>(".timeline-card").forEach((card, i) => {
      const isLeft = i % 2 === 0;
      gsap.fromTo(
        card,
        { x: isLeft ? -100 : 100, opacity: 0 },
        {
          x: 0,
          opacity: 1,
          duration: 0.6,
          ease: "back.out(1.7)",
          scrollTrigger: {
            trigger: card,
            start: "top 85%",
            toggleActions: "play none none reverse",
          },
        }
      );
    });
  }, { scope: containerRef, dependencies: [displayEvents.length] });

  return (
    <section ref={containerRef} className="relative overflow-hidden bg-background py-24">
      <div className="mb-16 text-center">
        <h2 className="text-3xl font-extrabold tracking-tight text-foreground">Incident Timeline</h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
          Scroll down to trace the exact sequence of telemetry events leading up to and during the incident.
        </p>
      </div>

      <div className="relative mx-auto max-w-4xl px-4">
        {/* The central line background */}
        <div className="absolute bottom-0 left-1/2 top-0 w-1 -translate-x-1/2 rounded-full bg-border/50"></div>
        {/* The central line progress filled */}
        <div className="timeline-line-progress absolute bottom-0 left-1/2 top-0 w-1 origin-top -translate-x-1/2 rounded-full bg-accent"></div>

        <div className="space-y-24">
          {displayEvents.map((ev, i) => {
            const isLeft = i % 2 === 0;
            const isCrit = ev.level === "critical";
            const isWarn = ev.level === "warn";
            
            let colorClass = "text-foreground";
            let borderColor = "border-border";
            let dotColor = "bg-primary";
            let ringColor = "ring-primary";
            
            if (isCrit) {
              colorClass = "text-destructive";
              borderColor = "border-destructive/40";
              dotColor = "bg-destructive";
              ringColor = "ring-destructive";
            } else if (isWarn) {
              colorClass = "text-warn";
              borderColor = "border-warn/40";
              dotColor = "bg-warn";
              ringColor = "ring-warn";
            }

            return (
              <div key={ev.id} className={`relative flex w-full items-center justify-between ${isLeft ? "flex-row-reverse" : ""}`}>
                <div className="w-5/12"></div>
                
                {/* Timeline Node */}
                <div className={`z-20 flex h-8 w-8 items-center justify-center rounded-full border-4 border-background shadow-lg ring-2 ring-offset-2 ring-offset-background ${dotColor} ${ringColor} shadow-${dotColor}/20`}>
                  <div className="h-2 w-2 rounded-full bg-background"></div>
                </div>
                
                {/* Timeline Card */}
                <div className="timeline-card w-5/12">
                  <div className={`rounded-xl border ${borderColor} bg-card/60 p-5 shadow-xl backdrop-blur ${isLeft ? "text-right" : "text-left"}`}>
                    <span className={`mb-2 block text-xs font-bold uppercase tracking-wider ${colorClass}`}>
                      T{ev.t >= 0 ? "+" : ""}{Number(ev.t).toFixed(1)}s
                    </span>
                    <h3 className="mb-1 text-lg font-bold text-foreground">{ev.code}</h3>
                    <p className="text-sm text-muted-foreground">{ev.message}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
