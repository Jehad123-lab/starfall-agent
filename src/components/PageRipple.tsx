import { geminiBeamColors, shadeTokens } from "../theme";

/**
 * Full-page single organic turbulence ring ripple (Shifat 2026-12-21 20:55
 * + 21:00 Dhaka): one refractive, colorful glowing iridescent ring with
 * RGB chromatic-aberration dispersion expands from the voice-button click
 * origin across the whole page. SVG filter (Shifat confirmed SVG filters
 * are supported everywhere).
 *
 * No solid lines (21:00 correction): the ring is soft displaced glow
 * only — every band is a wide stroke, warped by feTurbulence +
 * feDisplacementMap, then softened by feGaussianBlur AFTER the
 * displacement in the same filter chain, so no crisp edge survives.
 * Chromatic dispersion is three wide, low-opacity red/green/blue glow
 * bands radius-offset around the iridescent core glow, screen-blended.
 * The UI under the ring refracts like water (21:02 correction): a
 * masked backdrop-filter band runs the page content itself through
 * feTurbulence + feDisplacementMap, so text/composer wobble as the
 * crest passes over them. Safari (no backdrop SVG filter) keeps the
 * blur/saturate fallback; the glow ring still shows everywhere.
 *
 * Refraction is the hero (21:06 correction): color is reduced to a
 * whisper (halo/core/channel opacities roughly a third, backdrop
 * saturation near neutral) while the page-displacement crest is wider
 * and stronger, so the eye reads the UI bending, not a colored ring.
 * Specular glint removed (21:11 correction): the thin white ring read
 * as a solid wire. Attention is grabbed by refraction alone, never by
 * a line or by color.
 *
 * No ghost doubles (21:17 correction): a semi-transparent displaced
 * copy blended over the original UI reads as doubled icons/text. The
 * refractive crest is therefore fully opaque where it passes (it
 * replaces the UI under it, like real water), with a short mask
 * feather, a gentler displacement, and strength controlled only by
 * the displacement scale envelope — at scale 0 the crest is identical
 * to the page, so it appears/disappears with nothing to ghost.
 *
 * Wider, softer, fainter glow (21:27 correction): every glow band is
 * ~1.6x wider, the post-displacement blur spread is up (9 -> 16), and
 * halo/core/channel opacities are down ~40%, so the ring reads as a
 * broad faint wash of color around the refraction, never a band. The
 * refractive crest widens with it; feather stays short so the wider
 * crest still cannot ghost.
 *
 * Perf on weak phones: exactly one ripple at a time (a new click replaces
 * the running one), one rAF loop for ~2x Shade Time 4x, static turbulence
 * seed (no per-frame noise re-seed; only the displacement scale eases),
 * pointer-events none, removed from the DOM when done, skipped entirely
 * under prefers-reduced-motion.
 */

const DURATION_MS = shadeTokens.Time["4x"] * 3; // 1200ms water-wave travel
let activeCleanup: (() => void) | null = null;

// Water-wave travel: gentle ease so the crest crosses the UI slowly
// enough for the refraction under it to be felt (not front-loaded).
const easeWave = (t: number) => 1 - Math.pow(1 - t, 1.6);

export function spawnPageRipple(originX: number, originY: number): void {
  if (typeof document === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  // Single ripple only: replace any running one.
  activeCleanup?.();

  const width = window.innerWidth;
  const height = window.innerHeight;
  const maxRadius =
    Math.hypot(Math.max(originX, width - originX), Math.max(originY, height - originY)) + 120;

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
  // to a wide soft annulus that travels with the ring (updated per frame).
  const refract = document.createElement("div");
  refract.style.cssText = [
    "position:absolute",
    "inset:0",
    "-webkit-backdrop-filter:blur(2px) saturate(1.08) brightness(1.02)",
    "backdrop-filter:url(#pr-refract) blur(0.6px) saturate(1.08) brightness(1.02)",
  ].join(";");
  wrap.appendChild(refract);

  const { red, blue, blueLight, green, yellow } = geminiBeamColors;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.style.cssText = "position:absolute;inset:0;display:block";

  // Soft displaced glow only: wide bands, feTurbulence noise displaces
  // them via feDisplacementMap, feGaussianBlur after displacement melts
  // every edge. Filter region is the full viewport (userSpaceOnUse) so
  // the expanding ring is never clipped by a bounding-box region.
  svg.innerHTML = `
    <defs>
      <linearGradient id="pr-iridescent" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${red}"/>
        <stop offset="28%" stop-color="${yellow}"/>
        <stop offset="52%" stop-color="${green}"/>
        <stop offset="76%" stop-color="${blue}"/>
        <stop offset="100%" stop-color="${blueLight}"/>
      </linearGradient>
      <filter id="pr-organic" filterUnits="userSpaceOnUse"
        x="-160" y="-160" width="${width + 320}" height="${height + 320}"
        color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.011 0.015"
          numOctaves="2" seed="7" result="noise"/>
        <feDisplacementMap id="pr-glow-displace" in="SourceGraphic" in2="noise" scale="14"
          xChannelSelector="R" yChannelSelector="G" result="displaced"/>
        <feGaussianBlur in="displaced" stdDeviation="16"/>
      </filter>
      <filter id="pr-refract" filterUnits="userSpaceOnUse"
        x="-160" y="-160" width="${width + 320}" height="${height + 320}"
        color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.008 0.011"
          numOctaves="2" seed="7" result="noise"/>
        <feDisplacementMap id="pr-page-displace" in="SourceGraphic" in2="noise" scale="0"
          xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>
    <g filter="url(#pr-organic)">
      <circle data-ring="halo" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="url(#pr-iridescent)" stroke-width="88" opacity="0"/>
      <circle data-ring="r" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="${red}" stroke-width="42" opacity="0"/>
      <circle data-ring="g" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="${green}" stroke-width="42" opacity="0"/>
      <circle data-ring="b" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="${blue}" stroke-width="42" opacity="0"/>
      <circle data-ring="core" cx="${originX}" cy="${originY}" r="0" fill="none"
        stroke="url(#pr-iridescent)" stroke-width="32" opacity="0"/>
    </g>
`;
  wrap.appendChild(svg);
  document.body.appendChild(wrap);

  const ring = (name: string) =>
    svg.querySelector<SVGCircleElement>(`[data-ring="${name}"]`)!;
  const rings = {
    halo: ring("halo"),
    r: ring("r"),
    g: ring("g"),
    b: ring("b"),
    core: ring("core"),
  };
  const displacement = svg.querySelector("#pr-glow-displace")!;
  const pageDisplacement = svg.querySelector("#pr-page-displace")!;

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
    const eased = easeWave(t);
    const radius = 10 + eased * maxRadius;
    // Dispersion grows then settles; glow breathes in, then melts out.
    const split = 3 + Math.sin(t * Math.PI) * 9;
    const fadeIn = Math.min(1, t / 0.12);
    const fadeOut = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
    const fade = fadeIn * fadeOut;

    // Organic warp grows with the ring so the young ring stays round-ish
    // and the full-page ring undulates like liquid.
    displacement.setAttribute("scale", String(14 + eased * 34));
    // Page content under the crest refracts hardest mid-travel. Scale
    // stays gentle (peak shift ~7px): stronger displacement tears
    // glyphs into offset copies that read as ghost doubles.
    pageDisplacement.setAttribute("scale", String(Math.sin(t * Math.PI) * 14 * fadeIn));

    rings.halo.setAttribute("r", String(radius));
    rings.halo.setAttribute("stroke-width", String(88 - eased * 28));
    rings.halo.setAttribute("opacity", String(0.08 * fade));
    rings.core.setAttribute("r", String(radius));
    rings.core.setAttribute("stroke-width", String(32 - eased * 8));
    rings.core.setAttribute("opacity", String(0.13 * fade));
    rings.r.setAttribute("r", String(radius + split));
    rings.g.setAttribute("r", String(radius));
    rings.b.setAttribute("r", String(Math.max(0, radius - split)));
    for (const channel of [rings.r, rings.g, rings.b]) {
      channel.setAttribute("opacity", String(0.04 * fade));
    }

    // Opaque crest, short feather: the displaced UI replaces the
    // original under the ring instead of blending over it (the old
    // 57px feather + fading opacity ghosted every icon/text it
    // crossed). Opacity stays 1 — the displacement envelope alone
    // brings the refraction in and out.
    const crest = 34;
    const feather = 10;
    const mask =
      `radial-gradient(circle at ${originX}px ${originY}px, ` +
      `transparent ${Math.max(0, radius - crest - feather)}px, black ${Math.max(0, radius - crest)}px, ` +
      `black ${radius + crest}px, transparent ${radius + crest + feather}px)`;
    refract.style.maskImage = mask;
    refract.style.webkitMaskImage = mask;
    refract.style.opacity = "1";

    if (t < 1) {
      rafId = requestAnimationFrame(frame);
    } else {
      cleanup();
    }
  };
  rafId = requestAnimationFrame(frame);
}
