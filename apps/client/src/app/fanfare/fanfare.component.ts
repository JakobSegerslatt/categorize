import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';

@Component({
  selector: 'app-fanfare',
  imports: [CommonModule],
  template: `
    <div class="fanfare" aria-hidden="true">
      @for (i of [0, 1, 2, 3, 4, 5, 6, 7]; track i) {
        <span class="fanfare__dot"></span>
      }
    </div>
  `,
  styles: `
    .fanfare {
      position: absolute;
      inset: -0.5rem auto auto 50%;
      width: 0;
      height: 0;
      pointer-events: none;
    }

    .fanfare__dot {
      --distance: 62px;
      position: absolute;
      left: 0;
      top: 0;
      width: 0.55rem;
      height: 0.55rem;
      border-radius: 50%;
      background: #10b981;
      opacity: 0;
      transform: translate(-50%, -50%) rotate(calc(var(--i) * 45deg))
        translateY(calc(var(--distance) * -1));
      animation: fanfare-pop 0.9s ease-out forwards;
    }

    .fanfare__dot:nth-child(1) {
      --i: 0;
      background: #10b981;
    }
    .fanfare__dot:nth-child(2) {
      --i: 1;
      background: #3b82f6;
    }
    .fanfare__dot:nth-child(3) {
      --i: 2;
      background: #22c55e;
    }
    .fanfare__dot:nth-child(4) {
      --i: 3;
      background: #f59e0b;
    }
    .fanfare__dot:nth-child(5) {
      --i: 4;
      background: #ec4899;
    }
    .fanfare__dot:nth-child(6) {
      --i: 5;
      background: #a855f7;
    }
    .fanfare__dot:nth-child(7) {
      --i: 6;
      background: #14b8a6;
    }
    .fanfare__dot:nth-child(8) {
      --i: 7;
      background: #f97316;
    }

    @keyframes fanfare-pop {
      0% {
        opacity: 0;
        transform: translate(-50%, -50%) scale(0.2)
          rotate(calc(var(--i) * 45deg)) translateY(-8px);
      }
      20% {
        opacity: 1;
      }
      100% {
        opacity: 0;
        transform: translate(-50%, -50%) scale(1)
          rotate(calc(var(--i) * 45deg)) translateY(calc(var(--distance) * -1));
      }
    }
  `,
})
export class FanfareComponent {}
