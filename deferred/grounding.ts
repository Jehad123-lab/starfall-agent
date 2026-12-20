// Grounding layer — swappable by design.
// Today: DOM [data-target] elements under the gaze point (demo desktop).
// Research upgrades slot in here without touching the intent engine:
//  - DOM / accessibility-tree candidate extraction (real browser via BrowserPod)
//  - OS accessibility tree candidates (Windows via WinPod UIA)
//  - Vision grounding model candidates (screenshot regions) as a last resort
// The intent engine only ever sees candidate ids + labels, never raw pixels.

export interface GroundCandidate {
  id: string;
  label: string;
  role: string;
  rect: { x: number; y: number; w: number; h: number }; // normalized 0..1
}

export interface GroundingProvider {
  name: string;
  /** Element id under a normalized gaze point, or null. */
  targetAt(gaze: { x: number; y: number }): string | null;
  /** All currently actionable candidates, for the model to choose among. */
  candidates(): GroundCandidate[];
}

export const domGrounding: GroundingProvider = {
  name: "dom-data-target",
  targetAt(gaze) {
    const el = document.elementFromPoint(gaze.x * window.innerWidth, gaze.y * window.innerHeight);
    return el?.closest<HTMLElement>("[data-target]")?.dataset.target ?? null;
  },
  candidates() {
    return [...document.querySelectorAll<HTMLElement>("[data-target]")].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        id: el.dataset.target ?? "",
        label: el.textContent?.trim() ?? "",
        role: el.getAttribute("role") ?? el.tagName.toLowerCase(),
        rect: {
          x: r.left / window.innerWidth,
          y: r.top / window.innerHeight,
          w: r.width / window.innerWidth,
          h: r.height / window.innerHeight,
        },
      };
    });
  },
};
