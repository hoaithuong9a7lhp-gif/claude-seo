/// <reference types="astro/client" />
declare module 'cloudflare:workers' {
  export const env: {
    DB: any;
    SITE_NAME: string;
    DEFAULT_COUNTRY: string;
    AMAZON_DEFAULT_TAG: string;
    CONTACT_EMAIL: string;
    ADMIN_USER?: string;
    ADMIN_PASSWORD?: string;
    ANALYTICS_SALT?: string;
  };
}
declare namespace App {
  interface Locals {
    visitorHash: string;
    variants: Record<string, string>;
    country: string;
    cfContext?: { waitUntil(p: Promise<unknown>): void };
  }
}
