import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional()
);

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  DATABASE_URL: z.string().min(1),
  AUTH_JWT_SECRET: z.string().min(16).default('dev-only-change-this-secret'),
  AUTH_TOKEN_ISSUER: z.string().default('categorize-api'),
  AUTH_TOKEN_AUDIENCE: z.string().default('categorize-client'),
  AUTH_DEMO_EMAIL: z.string().email().default('demo@categorize.local'),
  AUTH_DEMO_PASSWORD: z.string().min(6).default('demo123'),
  OPENROUTER_API_KEY: optionalNonEmptyString,
  OPENROUTER_MODEL: z.string().default('~openai/gpt-mini-latest'),
  GOOGLE_DOCUMENT_AI_PROJECT_ID: optionalNonEmptyString,
  GOOGLE_DOCUMENT_AI_LOCATION: optionalNonEmptyString,
  GOOGLE_DOCUMENT_AI_PROCESSOR_ID: optionalNonEmptyString,
  GOOGLE_APPLICATION_CREDENTIALS: optionalNonEmptyString,
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse(env);
}
