import { createSecretKey } from 'node:crypto';

import { JWTPayload, SignJWT, jwtVerify } from 'jose';

import { AppConfig } from './config';

export type AuthUser = {
  userId: string;
  email: string;
  roles: string[];
};

function getJwtKey(secret: string): Uint8Array {
  return createSecretKey(Buffer.from(secret, 'utf-8')).export() as Uint8Array;
}

export async function signAccessToken(
  user: AuthUser,
  config: AppConfig,
): Promise<string> {
  return new SignJWT({
    email: user.email,
    roles: user.roles,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(config.AUTH_TOKEN_ISSUER)
    .setAudience(config.AUTH_TOKEN_AUDIENCE)
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(getJwtKey(config.AUTH_JWT_SECRET));
}

export async function verifyAccessToken(
  token: string,
  config: AppConfig,
): Promise<AuthUser> {
  const { payload } = await jwtVerify(
    token,
    getJwtKey(config.AUTH_JWT_SECRET),
    {
      issuer: config.AUTH_TOKEN_ISSUER,
      audience: config.AUTH_TOKEN_AUDIENCE,
    },
  );

  return toAuthUser(payload);
}

function toAuthUser(payload: JWTPayload): AuthUser {
  return {
    userId: payload.sub ?? '',
    email: typeof payload.email === 'string' ? payload.email : '',
    roles: Array.isArray(payload.roles)
      ? payload.roles.filter((item): item is string => typeof item === 'string')
      : [],
  };
}
