export {};

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initDataUnsafe?: {
          user?: {
            first_name?: string;
            photo_url?: string;
            username?: string;
          };
        };
      };
    };
  }
}
