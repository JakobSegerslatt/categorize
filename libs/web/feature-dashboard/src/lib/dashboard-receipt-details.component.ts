import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
  selector: 'app-dashboard-receipt-details',
  imports: [
    CommonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './dashboard-receipt-details.component.html',
  styleUrl: './dashboard-receipt-details.component.scss',
})
export class DashboardReceiptDetailsComponent {
  @Input({ required: true }) receiptId!: string;
  @Input({ required: true }) isLoading!: boolean;
  @Input() errorMessage: string | null = null;
  @Input() rawOcrText: string | null = null;
}
