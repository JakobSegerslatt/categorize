import {
  Component,
  Injectable,
  EventEmitter,
  inject,
  Input,
  Output,
  SimpleChanges,
  OnChanges,
} from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MatDateFormats,
  NativeDateAdapter,
} from '@angular/material/core';
import {
  MatDatepicker,
  MatDatepickerModule,
} from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

const DASHBOARD_PERIOD_DATE_FORMATS: MatDateFormats = {
  parse: {
    dateInput: null,
  },
  display: {
    dateInput: 'dashboard-period-input',
    monthYearLabel: { month: 'short', year: 'numeric' },
    dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
  },
};

@Injectable()
class DashboardPeriodDateAdapter extends NativeDateAdapter {
  private mode: 'monthly' | 'yearly' = 'monthly';

  setMode(mode: 'monthly' | 'yearly'): void {
    this.mode = mode;
  }

  override format(date: Date, displayFormat: object): string {
    if ((displayFormat as unknown) === 'dashboard-period-input') {
      if (this.mode === 'yearly') {
        return new Intl.DateTimeFormat(this.locale, { year: 'numeric' }).format(
          date,
        );
      }
      return new Intl.DateTimeFormat(this.locale, {
        month: 'long',
        year: 'numeric',
      }).format(date);
    }
    return super.format(date, displayFormat);
  }
}

@Component({
  selector: 'app-dashboard-period-picker-field',
  imports: [
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  providers: [
    { provide: DateAdapter, useClass: DashboardPeriodDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: DASHBOARD_PERIOD_DATE_FORMATS },
  ],
  templateUrl: './dashboard-period-picker-field.component.html',
  styleUrl: './dashboard-period-picker-field.scss',
})
export class DashboardPeriodPickerFieldComponent implements OnChanges {
  @Input({ required: true }) mode!: 'monthly' | 'yearly';
  @Input({ required: true }) model!: Date;
  @Input() startAt: Date | null = null;
  @Output() readonly periodChange = new EventEmitter<Date>();

  private readonly dateAdapter = inject(
    DateAdapter<Date>,
  ) as DashboardPeriodDateAdapter;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['mode']) {
      this.dateAdapter.setMode(this.mode);
    }
  }

  protected get label(): string {
    return this.mode === 'monthly' ? 'Månad' : 'År';
  }

  protected onDateSelected(
    normalized: Date,
    picker: MatDatepicker<Date>,
  ): void {
    picker.close();
    const year = normalized.getFullYear();
    const month = normalized.getMonth();
    if (this.model.getFullYear() === year && this.model.getMonth() === month) {
      return;
    }
    this.periodChange.emit(new Date(year, month, 1));
  }
}
