/** @type {import('next').NextConfig} */
const legacySectionRoutes = [
  'library',
  'profile',
  'eligibility',
  'photo',
  'winner',
  'premium',
];

const nextConfig = {
  poweredByHeader: false,
  async rewrites() {
    return {
      beforeFiles: legacySectionRoutes.map((section) => ({
        source: `/${section}`,
        destination: '/',
      })),
    };
  },
};

export default nextConfig;
