// Every test comes from the same address, so the normal limits would stop them. limits.test.ts sets its own.
process.env.EMAIL_RATE_LIMIT_MAX ??= '10000';
process.env.RATE_LIMIT_MAX ??= '100000';
