import { registerLocaleData } from '@angular/common';
import localeSv from '@angular/common/locales/sv';
import {
  ApplicationConfig,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter } from '@angular/router';
import { provideNativeDateAdapter } from '@angular/material/core';
import { appRoutes } from './app.routes';
import { authTokenInterceptor } from './auth/auth-token.interceptor';
import { authUnauthorizedInterceptor } from './auth/auth-unauthorized.interceptor';

registerLocaleData(localeSv);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAnimationsAsync(),
    provideRouter(appRoutes),
    provideHttpClient(
      withInterceptors([authTokenInterceptor, authUnauthorizedInterceptor]),
    ),
    provideNativeDateAdapter(),
    { provide: LOCALE_ID, useValue: 'sv-SE' },
  ],
};
