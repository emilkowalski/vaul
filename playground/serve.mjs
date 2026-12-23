import { serve } from '@vaul/conformance/server';

const { url } = await serve('dist', { port: Number(process.env.PORT ?? 3460), host: process.env.HOST });
console.log(`Vaul playground at ${url}/`);
