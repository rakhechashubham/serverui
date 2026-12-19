import type { Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { createFramePacer } from "@/src/lib/editor-prefs";

export type SmoothCaretOptions = {
  enabled: boolean;
  cursorBlink: boolean;
  blinkRateMs: number;
  targetFps: number | null;
  durationMs: number;
  caretColor: string;
};

/**
 * Renders a GPU-accelerated Microsoft Word–style smooth caret overlay inside
 * CodeMirror's scrollDOM:
 * - Uses `view.requestMeasure` so coordinates are always measured post-layout
 *   after typing, wrapping, or Enter presses.
 * - Glides fluidly with exponential damping tuned to the chosen FPS tier and
 *   briefly stretches horizontally on fast jumps (soft motion-trail feel).
 * - Snaps immediately during scrolling so the caret never drifts behind text.
 * - Drives smooth sine fade-blinking directly in JS so OS reduced-motion
 *   cannot freeze the caret when editor animations are explicitly enabled.
 */
export function createSmoothCaretExtension(options: SmoothCaretOptions): Extension {
  if (!options.enabled) return [];

  const targetFps = options.targetFps === 0 ? null : options.targetFps;
  const glideDurationMs = Math.max(70, Math.min(280, options.durationMs || 160));
  const blinkPeriodMs = options.blinkRateMs > 0 ? options.blinkRateMs : 1080;

  return ViewPlugin.fromClass(
    class SmoothCaretPlugin {
      private readonly caret: HTMLDivElement;
      private readonly pacer = createFramePacer(targetFps);
      private readonly scrollListener: () => void;
      private readonly measureKey = {};
      private rafId = 0;
      private blinkRafId = 0;
      private currentX = 0;
      private currentY = 0;
      private currentH = 18;
      private currentW = 2;
      private targetX = 0;
      private targetY = 0;
      private targetH = 18;
      private typingPulse = 0;
      private initialized = false;
      private hasVisibleCoords = false;
      private lastActivityAt = performance.now();
      private lastFrameAt = 0;
      private pendingInstant = true;
      private disposed = false;

      constructor(private readonly view: EditorView) {
        this.caret = document.createElement("div");
        this.caret.className = "sui-smooth-caret";
        this.caret.setAttribute("aria-hidden", "true");
        this.caret.style.backgroundColor = options.caretColor;
        this.caret.style.color = options.caretColor;
        this.caret.style.opacity = "0";
        this.caret.style.width = "2px";
        this.caret.style.transform = "translate3d(0px, 0px, 0px) scaleY(1)";

        const scrollParent = this.view.scrollDOM;
        if (getComputedStyle(scrollParent).position === "static") {
          scrollParent.style.position = "relative";
        }
        scrollParent.appendChild(this.caret);

        this.scrollListener = () => {
          this.scheduleMeasure(true);
        };
        scrollParent.addEventListener("scroll", this.scrollListener, { passive: true });

        this.scheduleMeasure(true);
        this.startBlinkLoop();
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.lastActivityAt = performance.now();
          this.typingPulse = 1;
          this.scheduleMeasure(false);
        } else if (update.selectionSet) {
          this.lastActivityAt = performance.now();
          this.scheduleMeasure(false);
        } else if (update.focusChanged || update.geometryChanged || update.viewportChanged) {
          this.lastActivityAt = performance.now();
          this.scheduleMeasure(true);
        }
        if (update.focusChanged) {
          if (this.view.hasFocus) {
            this.startBlinkLoop();
          } else {
            this.stopBlinkLoop();
            this.caret.style.opacity = "0";
          }
        }
      }

      private setNativeCursorHidden(hidden: boolean) {
        if (hidden) {
          this.view.dom.setAttribute("data-smooth-caret", "active");
        } else {
          this.view.dom.removeAttribute("data-smooth-caret");
        }
      }

      private measureHead(): { x: number; y: number; h: number } | null {
        const head = this.view.state.selection.main.head;
        let rect: { left: number; top: number; bottom: number } | null = null;
        try {
          rect = this.view.coordsAtPos(head);
        } catch {
          return null;
        }
        if (!rect || (!rect.left && !rect.top && !rect.bottom)) return null;
        const scrollRect = this.view.scrollDOM.getBoundingClientRect();
        if (!scrollRect.width && !scrollRect.height) return null;
        const h = Math.max(12, Math.round(rect.bottom - rect.top));
        return {
          x: rect.left - scrollRect.left + this.view.scrollDOM.scrollLeft,
          y: rect.top - scrollRect.top + this.view.scrollDOM.scrollTop,
          h,
        };
      }

      private scheduleMeasure(instant: boolean) {
        if (this.disposed) return;
        this.pendingInstant = this.pendingInstant && instant;
        if (!instant) this.pendingInstant = false;

        this.view.requestMeasure({
          key: this.measureKey,
          read: () => this.measureHead(),
          write: (coords) => {
            const snap = this.pendingInstant;
            this.pendingInstant = true;
            this.applyMeasuredCoords(coords, snap);
          },
        });
      }

      private applyMeasuredCoords(coords: { x: number; y: number; h: number } | null, instant: boolean) {
        if (this.disposed) return;
        if (!coords) {
          this.hasVisibleCoords = false;
          this.setNativeCursorHidden(false);
          this.caret.style.opacity = "0";
          return;
        }

        this.hasVisibleCoords = true;
        this.setNativeCursorHidden(this.view.hasFocus);
        this.targetX = coords.x;
        this.targetY = coords.y;
        this.targetH = coords.h;

        if (!this.initialized || instant) {
          this.initialized = true;
          this.currentX = coords.x;
          this.currentY = coords.y;
          this.currentH = coords.h;
          this.currentW = 2;
          this.typingPulse = 0;
          this.applyTransform();
          this.applyOpacity(performance.now());
          return;
        }

        this.applyOpacity(performance.now());
        this.ensureGlideLoop();
      }

      private applyTransform() {
        const scaleY = 1 + this.typingPulse * 0.14;
        this.caret.style.width = `${this.currentW.toFixed(2)}px`;
        this.caret.style.height = `${this.currentH.toFixed(1)}px`;
        this.caret.style.transform = `translate3d(${this.currentX.toFixed(2)}px, ${this.currentY.toFixed(2)}px, 0px) scaleY(${scaleY.toFixed(3)})`;
      }

      private applyOpacity(now: number) {
        if (!this.view.hasFocus || !this.hasVisibleCoords) {
          this.caret.style.opacity = "0";
          return;
        }
        if (!options.cursorBlink) {
          this.caret.style.opacity = "1";
          return;
        }
        const idleMs = now - this.lastActivityAt;
        // Hold caret crisp & solid while actively typing or moving like Microsoft Word.
        if (idleMs < 420) {
          this.caret.style.opacity = "1";
          return;
        }
        const cyclePos = ((idleMs - 420) % blinkPeriodMs) / blinkPeriodMs;
        // Graceful cosine fade blink (1.0 -> 0.04 -> 1.0).
        const wave = 0.5 + 0.5 * Math.cos(cyclePos * Math.PI * 2);
        const eased = Math.pow(wave, 1.2);
        this.caret.style.opacity = (0.04 + eased * 0.96).toFixed(3);
      }

      private ensureGlideLoop() {
        if (this.rafId || this.disposed) return;
        this.lastFrameAt = performance.now();
        this.pacer.reset();
        const step = (now: number) => {
          this.rafId = 0;
          if (this.disposed) return;
          if (!this.pacer.shouldRender(now)) {
            this.rafId = window.requestAnimationFrame(step);
            return;
          }
          const dt = Math.min(64, Math.max(1, now - this.lastFrameAt));
          this.lastFrameAt = now;

          // Luxurious Word-style ease-out glide scaled to the configured animation tier.
          const tau = Math.max(26, glideDurationMs * 0.36);
          const alpha = 1 - Math.exp(-dt / tau);
          const dx = this.targetX - this.currentX;
          const dy = this.targetY - this.currentY;
          this.currentX += dx * alpha;
          this.currentY += dy * alpha;
          this.currentH += (this.targetH - this.currentH) * alpha;
          // Subtle horizontal motion stretch on fast cursor travel, settling to 2px.
          const targetW = Math.min(4.2, 2 + Math.abs(dx) * 0.06);
          this.currentW += (targetW - this.currentW) * Math.min(1, alpha * 1.4);
          this.typingPulse *= Math.exp(-dt / 70);

          const donePos =
            Math.abs(dx) < 0.2 &&
            Math.abs(dy) < 0.2 &&
            Math.abs(this.targetH - this.currentH) < 0.2 &&
            Math.abs(2 - this.currentW) < 0.08 &&
            this.typingPulse < 0.02;

          if (donePos) {
            this.currentX = this.targetX;
            this.currentY = this.targetY;
            this.currentH = this.targetH;
            this.currentW = 2;
            this.typingPulse = 0;
            this.applyTransform();
            return;
          }

          this.applyTransform();
          this.rafId = window.requestAnimationFrame(step);
        };
        this.rafId = window.requestAnimationFrame(step);
      }

      private startBlinkLoop() {
        if (this.blinkRafId || this.disposed || !options.cursorBlink) {
          if (!options.cursorBlink && this.view.hasFocus && this.hasVisibleCoords) {
            this.caret.style.opacity = "1";
          }
          return;
        }
        const blinkPacer = createFramePacer(targetFps);
        const tick = (now: number) => {
          this.blinkRafId = 0;
          if (this.disposed || !this.view.hasFocus) return;
          if (blinkPacer.shouldRender(now)) {
            this.applyOpacity(now);
          }
          this.blinkRafId = window.requestAnimationFrame(tick);
        };
        this.blinkRafId = window.requestAnimationFrame(tick);
      }

      private stopBlinkLoop() {
        if (this.blinkRafId) {
          window.cancelAnimationFrame(this.blinkRafId);
          this.blinkRafId = 0;
        }
      }

      destroy() {
        this.disposed = true;
        if (this.rafId) window.cancelAnimationFrame(this.rafId);
        this.stopBlinkLoop();
        this.view.scrollDOM.removeEventListener("scroll", this.scrollListener);
        this.setNativeCursorHidden(false);
        this.caret.remove();
      }
    },
  );
}
