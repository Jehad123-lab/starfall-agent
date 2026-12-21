import { geminiBeamColors, shadeTokens } from "../theme";

/**
 * Full-page single organic turbulence ring ripple (Shifat 2026-12-21 20:55
 * Dhaka): one refractive, colorful glowing iridescent ring with RGB
 * chromatic-aberration dispersion expands from the voice-button click
 * origin across the whole page. SVG filter (Shifat confirmed SVG filters
 * are supported everywhere): feTurbulence + feDisplacementMap warps the
 * ring organically; three channel-split copies (red/green/blue strokes,
 * screen-blended, radius-offset) give the dispersion fringes; a masked
 * backdrop-filter band on the ring refracts/saturates the page behind it.
 *
 * Perf on weak phones: exactly one ripple at a time (a new click replaces
 * the running one), one rAF loop for ~2x Shade Time 4x, static turbulence
 * (no per-frame filter re-seed), pointer-events none, removed from the DOM
 * when done, skipped entirely under prefers-reduced-motion.
 */

const DURATION_MS = shadeTokens.Time["4x"] * 2; // 800ms from Theme time token
let activeCleanup: (() => void) | null = null;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

export function spawnPageRipple(originX: number, originY: number): void {
  if (typeof document === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  // Single ripple only: replace any running one.
  activeCleanup?.();

  const width = window.innerWidth;
  const height = window.innerHeight;
  const maxRadius =
    Math.hypot(Math.max(originX, width - originX), Math.max(originY, height - originY)) + 80;

  const wrap = document.createElement("div");
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:var(--z-toast,45)",
    "pointer-events:none",
    "overflow:hidden",
  ].join(";");

  // Refractive band: page behind the ring is blurred + saturated, masked
  // to a soft annulus that travels with the ring (updated per frame).
  const refract = document.createElement("div");
  refract.style.cssText = [
    "position:absolute",
    "inset:0",
    "backdrop-filter:blur(3px) saturate(1.7) brightness(1.08)",
    "-webkit-backdrop-filter:blur(3px) saturate(1.7) brightness(1.08)",
  ].join(";");
  wrap.appendChild(refract);

  const { red, blue, blueLight, green, yellow } = geminiBeamColors;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.style.cssText = "position:absolute;inset:0;display:block";

  // Iridescent Gemini gradient + organic turbulence displacement + glow.
  svg.innerHTML = `
    <defs>
      <linearGradient id="pr-iridescent" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${red}"/>
        <stop offset="28%" stop-color="${yellow}"/>
        <stop offset="52%" stop-color="${green}"/>
        <stop offset="76%" stop-color="${blue}"/>
        <stop offset="100%" stop-color="${blueLight}"/>
      </linearGradient>
      <filter id="pr-turbulence" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="2" seed="7" result="noise"/>
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="58" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
      <filter id="pr-glow" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="10"/>
      </filter>
    </defs>
    <g filter="url(#pr-turbulence)">
      <circle data-ring="glow" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="url(#pr-iridescent)" stroke-width="26" opacity="0.55" filter="url(#pr-glow)"/>
      <circle data-ring="r" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="${red}" stroke-width="3" opacity="0.75" style="mix-blend-mode:screen"/>
      <circle data-ring="g" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="${green}" stroke-width="3" opacity="0.75" style="mix-blend-mode:screen"/>
      <circle data-ring="b" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="${blue}" stroke-width="3" opacity="0.75" style="mix-blend-mode:screen"/>
      <circle data-ring="core" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="url(#pr-iridescent)" stroke-width="5" opacity="0.95"/>
    </g>`;
  wrap.appendChild(svg);
  document.body.appendChild(wrap);

  const ring = (name: string) =>
    svg.querySelector<SVGCircleElement>(`[data-ring="${name}"]`)!;
  const rings = {
    glow: ring("glow"),
    r: ring("r"),
    g: ring("g"),
    b: ring("b"),
    core: ring("core"),
  };

  let rafId = 0;
  let start = 0;
  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    wrap.remove();
    if (activeCleanup === cleanup) activeCleanup = null;
  };
  activeCleanup = cleanup;

  const frame = (now: number) => {
    if (!start) start = now;
    const t = Math.min(1, (now - start) / DURATION_MS);
    const eased = easeOutCubic(t);
    const radius = 24 + eased * maxRadius;
    // Dispersion grows then settles; ring thins as it expands.
    const split = 2 + Math.sin(t * Math.PI) * 7;
    const fade = t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45;

    rings.core.setAttribute("r", String(radius));
    rings.core.setAttribute("stroke-width", String(5 - eased * 3));
    rings.core.setAttribute("opacity", String(0.95 * fade));
    rings.glow.setAttribute("r", String(radius));
    rings.glow.setAttribute("opacity", String(0.55 * fade));
    rings.r.setAttribute("r", String(radius + split));
    rings.g.setAttribute("r", String(radius));
    rings.b.setAttribute("r", String(Math.max(0, radius - split)));
    for (const channel of [rings.r, rings.g, rings.b]) {
      channel.setAttribute("opacity", String(0.75 * fade));
    }

    const band = 46;
    const mask =
      `radial-gradient(circle at ${originX}px ${originY}px, ` +
      `transparent ${Math.max(0, radius - band)}px, black ${radius}px, ` +
      `transparent ${radius + band}px)`;
    refract.style.maskImage = mask;
    refract.style.webkitMaskImage = mask;
    refract.style.opacity = String(fade);

    if (t < 1) {
      rafId = requestAnimationFrame(frame);
    } else {
      cleanup();
    }
  };
  rafId = requestAnimationFrame(frame);
}
