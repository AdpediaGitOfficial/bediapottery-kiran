import { Component, computed, input, signal } from '@angular/core';

export interface Point {
  label: string;
  value: number;
}

/** Dependency-free SVG area chart with a hover tooltip. */
@Component({
  selector: 'app-line-chart',
  template: `
    <div class="wrap" (mouseleave)="hover.set(null)">
      <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none" role="img" [attr.aria-label]="ariaLabel()" (mousemove)="onMove($event)">
        <defs>
          <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#08463d" stop-opacity=".22" />
            <stop offset="100%" stop-color="#08463d" stop-opacity="0" />
          </linearGradient>
        </defs>
        @for (t of yTicks(); track t.y) {
          <line [attr.x1]="PL" [attr.x2]="W - PR" [attr.y1]="t.y" [attr.y2]="t.y" stroke="#ebe6e0" />
          <text [attr.x]="PL - 8" [attr.y]="t.y + 4" text-anchor="end" class="axis">{{ t.label }}</text>
        }
        @if (area()) { <path [attr.d]="area()" fill="url(#fill)" /> }
        @if (line()) { <path [attr.d]="line()" fill="none" stroke="#08463d" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" /> }
        @for (x of xTicks(); track x.x) {
          <text [attr.x]="x.x" [attr.y]="H - 8" text-anchor="middle" class="axis">{{ x.label }}</text>
        }
        @if (hovered(); as h) {
          <line [attr.x1]="h.x" [attr.x2]="h.x" [attr.y1]="PT" [attr.y2]="H - PB" stroke="#ddd6ce" stroke-dasharray="3 3" />
          <circle [attr.cx]="h.x" [attr.cy]="h.y" r="4.5" fill="#fff" stroke="#08463d" stroke-width="2" />
        }
      </svg>
      @if (hovered(); as h) {
        <div class="tip" [style.left.%]="(h.x / W) * 100"><strong>{{ h.value }}</strong><span>{{ h.label }}</span></div>
      }
    </div>
  `,
  styles: `
    .wrap { position: relative; width: 100%; }
    svg { width: 100%; height: 260px; display: block; overflow: visible; }
    .axis { font-size: 11px; fill: var(--bp-muted); }
    .tip { position: absolute; top: 0; transform: translate(-50%, -4px); background: #101412; color: #fff; padding: 6px 10px; border-radius: 8px; font-size: 12px; display: grid; text-align: center; pointer-events: none; white-space: nowrap; }
    .tip span { color: #bdb4ac; }
  `,
})
export class LineChart {
  readonly data = input.required<Point[]>();
  readonly ariaLabel = input('Trend chart');

  protected readonly W = 720;
  protected readonly H = 260;
  protected readonly PL = 36;
  protected readonly PR = 12;
  protected readonly PT = 14;
  protected readonly PB = 28;
  protected readonly hover = signal<number | null>(null);

  private readonly max = computed(() => Math.max(4, ...this.data().map((d) => d.value)));

  private readonly pts = computed(() => {
    const d = this.data();
    const n = d.length;
    const innerW = this.W - this.PL - this.PR;
    const innerH = this.H - this.PT - this.PB;
    const top = Math.ceil(this.max() / 4) * 4;
    return d.map((p, i) => ({
      x: this.PL + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW),
      y: this.PT + innerH - (p.value / top) * innerH,
      value: p.value,
      label: p.label,
    }));
  });

  /** Smooth line through the points (Catmull-Rom → cubic Bézier). */
  protected readonly line = computed(() => {
    const p = this.pts();
    if (!p.length) return '';
    let d = `M${p[0].x},${p[0].y}`;
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[i - 1] ?? p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] ?? p2;
      const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`;
    }
    return d;
  });

  protected readonly area = computed(() => {
    const p = this.pts();
    return p.length ? `${this.line()} L${p[p.length - 1].x},${this.H - this.PB} L${p[0].x},${this.H - this.PB} Z` : '';
  });

  protected readonly yTicks = computed(() => {
    const top = Math.ceil(this.max() / 4) * 4;
    const innerH = this.H - this.PT - this.PB;
    return [0, 1, 2, 3, 4].map((i) => ({ y: this.PT + innerH - (i / 4) * innerH, label: String(Math.round((top / 4) * i)) }));
  });

  protected readonly xTicks = computed(() => {
    const p = this.pts();
    const step = Math.max(1, Math.ceil(p.length / 7));
    return p.filter((_, i) => i % step === 0).map((q) => ({ x: q.x, label: q.label.slice(5) }));
  });

  protected readonly hovered = computed(() => {
    const i = this.hover();
    return i === null ? null : (this.pts()[i] ?? null);
  });

  protected onMove(e: MouseEvent): void {
    const p = this.pts();
    if (!p.length) return;
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * this.W;
    let best = 0;
    for (let i = 1; i < p.length; i++) if (Math.abs(p[i].x - x) < Math.abs(p[best].x - x)) best = i;
    this.hover.set(best);
  }
}
