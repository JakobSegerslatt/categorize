import { AuthContextDto, AuthContextSchema } from 'shared-types';

export interface User {
  readonly id: string;
  readonly email: string;
  readonly roles: ReadonlyArray<string>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateUserInput {
  email: string;
  roles?: string[];
}

export function createUser(input: CreateUserInput): User {
  const authContext = AuthContextSchema.parse({
    userId: crypto.randomUUID(),
    email: input.email,
    roles: input.roles ?? [],
  });

  const now = new Date();
  return toUser(authContext, now, now);
}

export function toUser(
  authContext: AuthContextDto,
  createdAt: Date = new Date(),
  updatedAt: Date = new Date(),
): User {
  const parsed = AuthContextSchema.parse(authContext);
  return {
    id: parsed.userId,
    email: parsed.email,
    roles: parsed.roles,
    createdAt,
    updatedAt,
  };
}
