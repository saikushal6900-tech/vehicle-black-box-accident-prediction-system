import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Lightweight scroll-triggered animation hook using Intersection Observer.
 * Returns a ref to attach to the element and an `isVisible` boolean.
 */
export function useScrollAnimate<T extends HTMLElement = HTMLDivElement>(options?: {
  threshold?: number;
  once?: boolean;
  rootMargin?: string;
}): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const { threshold = 0.08, once = true, rootMargin = "0px 0px -40px 0px" } = options ?? {};

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Check if element is already within viewport on initial render
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      setIsVisible(true);
      if (once) return;
    }

    if (typeof IntersectionObserver === "undefined") {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) {
          setIsVisible(true);
          if (once) observer.unobserve(el);
        } else if (!once) {
          setIsVisible(false);
        }
      },
      { threshold, rootMargin },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold, once, rootMargin]);

  return [ref, isVisible];
}

/**
 * Convenience: returns a className string for visible animated effect.
 * Attach the ref to the container and spread the className.
 */
export function useAnimateClass(
  variant: "fade-up" | "fade-in" | "fade-left" | "fade-right" | "popup" | "scale-in" | "glow-reveal" = "fade-up",
  options?: { threshold?: number; once?: boolean; rootMargin?: string; delay?: string },
): [RefObject<HTMLDivElement | null>, string] {
  const [ref, isVisible] = useScrollAnimate<HTMLDivElement>(options);
  const delayStyle = options?.delay ? ` scroll-delay-${options.delay}` : "";
  const cls = `scroll-animate scroll-${variant}${isVisible ? " scroll-visible" : ""}${delayStyle}`;
  return [ref, cls];
}

/**
 * Tracks current window scroll position, normalized progress [0, 100]%, and scroll direction.
 */
export function useScrollProgress() {
  const [progress, setProgress] = useState(0);
  const [isScrolled, setIsScrolled] = useState(false);
  const [scrollDirection, setScrollDirection] = useState<"up" | "down">("up");
  const lastScrollY = useRef(0);

  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollY = window.scrollY;
          const totalHeight = document.documentElement.scrollHeight - window.innerHeight;
          const pct = totalHeight > 0 ? Math.min(100, Math.max(0, (scrollY / totalHeight) * 100)) : 0;
          
          setProgress(pct);
          setIsScrolled(scrollY > 120);
          
          if (Math.abs(scrollY - lastScrollY.current) > 5) {
            setScrollDirection(scrollY > lastScrollY.current ? "down" : "up");
            lastScrollY.current = scrollY;
          }
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return { progress, isScrolled, scrollDirection };
}

/**
 * Tracks which section ID is currently active based on viewport scroll position.
 */
export function useActiveSection(sectionIds: string[], offset = 180) {
  const [activeSection, setActiveSection] = useState<string>(sectionIds[0] || "");

  useEffect(() => {
    let ticking = false;

    const checkActive = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollPosition = window.scrollY + offset;
          
          for (let i = sectionIds.length - 1; i >= 0; i--) {
            const id = sectionIds[i];
            if (!id) continue;
            const el = document.getElementById(id);
            if (el) {
              const top = el.offsetTop;
              if (scrollPosition >= top) {
                setActiveSection(id);
                ticking = false;
                return;
              }
            }
          }
          if (sectionIds[0]) setActiveSection(sectionIds[0]);
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", checkActive, { passive: true });
    checkActive();

    return () => window.removeEventListener("scroll", checkActive);
  }, [sectionIds, offset]);

  return activeSection;
}

/**
 * Smoothly scrolls to a given DOM element ID with header offset.
 */
export function scrollToSection(id: string, offset = 80) {
  const el = document.getElementById(id);
  if (!el) return;
  const elementPosition = el.getBoundingClientRect().top;
  const offsetPosition = elementPosition + window.pageYOffset - offset;
  window.scrollTo({
    top: Math.max(0, offsetPosition),
    behavior: "smooth",
  });
}
