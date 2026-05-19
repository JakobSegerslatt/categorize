import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { AuthService } from './auth.service';

const AUTH_LOGIN_URL = '/api/auth/login';

export const authUnauthorizedInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((err: unknown) => {
      const isLoginAttempt =
        req.method === 'POST' &&
        (req.url === AUTH_LOGIN_URL || req.url.endsWith(AUTH_LOGIN_URL));

      if (
        err instanceof HttpErrorResponse &&
        err.status === 401 &&
        !isLoginAttempt
      ) {
        auth.logout();
        void router.navigate(['/login']);
      }

      return throwError(() => err);
    }),
  );
};
