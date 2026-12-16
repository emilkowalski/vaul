const { networkInterfaces } = require('os');

// Lets phones and tablets on the same network load the dev server, for /playground.
const lanAddresses = Object.values(networkInterfaces())
  .flat()
  .filter((address) => address && address.family === 'IPv4' && !address.internal)
  .map((address) => address.address);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // `scripts/bench.mjs` builds into its own directory, so it never touches the dev server's.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  devIndicators: false,
  allowedDevOrigins: [...lanAddresses, '*.local'],
};

module.exports = nextConfig;
