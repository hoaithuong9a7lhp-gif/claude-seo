import { bindings, defineConfig } from "cf/config";

/**
 * Cloudflare Worker configuration (replaces wrangler.jsonc in the current toolchain).
 * D1 migrations live in db/migrations and are applied with `npm run db:migrate:*`.
 * Secrets are declared here and set with the Cloudflare CLI / dashboard; locally they
 * are read from .dev.vars (see .dev.vars.example).
 */
export default defineConfig({
	worker: {
		name: "scenefinder",
		compatibilityDate: "2026-11-01",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint: "@astrojs/cloudflare/entrypoints/server",
		observability: { enabled: true },
		env: {
			SITE_NAME: bindings.text("SceneFinder"),
			DEFAULT_COUNTRY: bindings.text("US"),
			// Default Amazon Associates tracking ID. Empty => plain, non-affiliate links.
			AMAZON_DEFAULT_TAG: bindings.text(""),
			CONTACT_EMAIL: bindings.text(""),
			ADMIN_USER: bindings.secret(),
			ADMIN_PASSWORD: bindings.secret(),
			ANALYTICS_SALT: bindings.secret(),
			DB: bindings.d1({
				name: "scenefinder",
				// LOCAL PLACEHOLDER. Replace with the id printed by `npx cf d1 create --name scenefinder`
				id: "11111111-1111-4111-8111-111111111111",
			}),
			ASSETS: bindings.assets(),
		},
	},
});
