import {
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { CapitalizePipe } from 'web-ui';

const LOCALE = 'sv-SE';
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

@Component({
  selector: 'app-dashboard-period-picker-field',
  imports: [CapitalizePipe, MatButtonModule, MatIconModule],
  templateUrl: './dashboard-period-picker-field.component.html',
  styleUrl: './dashboard-period-picker-field.scss',
})
export class DashboardPeriodPickerFieldComponent {
  @Input({ required: true }) mode!: 'monthly' | 'yearly';
  @Input({ required: true }) model!: Date;
  @Output() readonly periodChange = new EventEmitter<Date>();

  protected get label(): string {
    return this.mode === 'monthly' ? 'Månad' : 'År';
  }

  protected get displayValue(): string {
    if (this.mode === 'yearly') {
      return new Intl.DateTimeFormat(LOCALE, { year: 'numeric' }).format(
        this.model,
      );
    }
    return new Intl.DateTimeFormat(LOCALE, {
      month: 'long',
      year: 'numeric',
    }).format(this.model);
  }

  protected get previousAriaLabel(): string {
    return this.mode === 'monthly' ? 'Föregående månad' : 'Föregående år';
  }

  protected get nextAriaLabel(): string {
    return this.mode === 'monthly' ? 'Nästa månad' : 'Nästa år';
  }

  protected get canGoPrevious(): boolean {
    const y = this.model.getFullYear();
    const m = this.model.getMonth();
    if (this.mode === 'yearly') {
      return y > MIN_YEAR;
    }
    return y > MIN_YEAR || m > 0;
  }

  protected get canGoNext(): boolean {
    const y = this.model.getFullYear();
    const m = this.model.getMonth();
    if (this.mode === 'yearly') {
      return y < MAX_YEAR;
    }
    return y < MAX_YEAR || m < 11;
  }

  protected goPrevious(): void {
    if (!this.canGoPrevious) {
      return;
    }
    const y = this.model.getFullYear();
    const m = this.model.getMonth();
    if (this.mode === 'yearly') {
      this.emitIfChanged(new Date(y - 1, 0, 1));
      return;
    }
    if (m === 0) {
      this.emitIfChanged(new Date(y - 1, 11, 1));
    } else {
      this.emitIfChanged(new Date(y, m - 1, 1));
    }
  }

  protected goNext(): void {
    if (!this.canGoNext) {
      return;
    }
    const y = this.model.getFullYear();
    const m = this.model.getMonth();
    if (this.mode === 'yearly') {
      this.emitIfChanged(new Date(y + 1, 0, 1));
      return;
    }
    if (m === 11) {
      this.emitIfChanged(new Date(y + 1, 0, 1));
    } else {
      this.emitIfChanged(new Date(y, m + 1, 1));
    }
  }

  private emitIfChanged(next: Date): void {
    const year = next.getFullYear();
    const month = next.getMonth();
    if (this.mode === 'monthly') {
      if (
        this.model.getFullYear() === year &&
        this.model.getMonth() === month
      ) {
        return;
      }
    } else if (this.model.getFullYear() === year) {
      return;
    }
    this.periodChange.emit(new Date(year, month, 1));
  }
}
