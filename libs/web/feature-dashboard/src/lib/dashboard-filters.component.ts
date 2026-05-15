import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import {
  MatButtonToggle,
  MatButtonToggleChange,
  MatButtonToggleGroup,
} from '@angular/material/button-toggle';

import { DashboardPeriodPickerFieldComponent } from './dashboard-period-picker-field.component';
import type { DashboardQuery } from 'web-data-access';

@Component({
  selector: 'app-dashboard-filters',
  imports: [
    CommonModule,
    MatButtonToggleGroup,
    MatButtonToggle,
    DashboardPeriodPickerFieldComponent,
  ],
  templateUrl: './dashboard-filters.component.html',
  styleUrl: './dashboard-filters.component.scss',
})
export class DashboardFiltersComponent {
  @Input({ required: true }) query!: DashboardQuery;
  @Output() readonly queryChange = new EventEmitter<DashboardQuery>();

  protected get periodModel(): Date {
    const month = this.query.month ?? 1;
    if (this.query.interval === 'monthly') {
      return new Date(this.query.year, month - 1, 1);
    }
    return new Date(this.query.year, 0, 1);
  }

  protected onIntervalToggle(ev: MatButtonToggleChange): void {
    const value = ev.value as 'monthly' | 'yearly';
    if (!value || value === this.query.interval) {
      return;
    }
    const next = { ...this.query, interval: value };
    if (value === 'yearly') {
      this.queryChange.emit({
        interval: 'yearly',
        mode: next.mode,
        view: next.view,
        year: next.year,
      });
      return;
    }
    if (next.month == null) {
      next.month = new Date().getUTCMonth() + 1;
    }
    this.queryChange.emit(next);
  }

  protected onViewToggle(ev: MatButtonToggleChange): void {
    const value = ev.value as DashboardQuery['view'];
    if (!value || value === this.query.view || value === 'trend') {
      return;
    }
    this.queryChange.emit({ ...this.query, view: value });
  }

  protected onModeToggle(ev: MatButtonToggleChange): void {
    const value = ev.value as 'amount' | 'percentage';
    if (!value || value === this.query.mode) {
      return;
    }
    this.queryChange.emit({ ...this.query, mode: value });
  }

  protected onPeriodSelected(normalized: Date): void {
    if (this.query.interval === 'yearly') {
      const year = normalized.getFullYear();
      if (year === this.query.year) {
        return;
      }
      this.queryChange.emit({
        interval: 'yearly',
        mode: this.query.mode,
        view: this.query.view,
        year,
      });
      return;
    }
    const year = normalized.getFullYear();
    const month = normalized.getMonth() + 1;
    if (year === this.query.year && month === this.query.month) {
      return;
    }
    this.queryChange.emit({ ...this.query, interval: 'monthly', year, month });
  }
}
