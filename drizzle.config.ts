import type { Config } from 'drizzle-kit';

export default {
    schema: ['./src/db/schema.ts', './src/db/auth-schema.ts'],
    out: './src/db/migrations',
    dialect: 'postgresql',
    dbCredentials: {
        url: process.env.POSTGRES_URL!,
    },
} satisfies Config;
