/** @type {import('next').NextConfig} */
const sectionRoutes = [
  'tools',
  'preparation',
  'library',
  'profile',
  'eligibility',
  'photo',
  'winner',
  'premium',
  'news',
];

const nextConfig = {
  poweredByHeader: false,
  async rewrites() {
    return {
      beforeFiles: sectionRoutes.map((section) => ({
        source: `/${section}`,
        destination: '/',
      })),
    };
  },
};

export default nextConfig;
