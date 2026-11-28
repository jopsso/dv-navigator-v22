/** @type {import('next').NextConfig} */
const sectionRoutes = [
  'tools',
  'preparation',
  'library',
  'profile',
  'eligibility',
  'photo',
  'documents',
  'assistant',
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
