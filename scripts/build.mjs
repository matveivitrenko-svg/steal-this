// .env sets NODE_ENV=development for the API/dev workflow. Force the frontend
// build to production so Vite resolves production React and removes dev checks.
process.env.NODE_ENV = 'production';

const { build } = await import('vite');
await build({ mode: 'production' });
