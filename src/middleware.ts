import { onRequest as handleCmsRequest } from "@acdh-oeaw/cms/astro/middleware";
import { defineMiddleware } from "astro:middleware";

function isPathWithin(pathname: string, prefix: string): boolean {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Baseline headers, which restrict nothing the site does. The content security policy only covers framing, form targets
 * and similar, not scripts - which would need hashes of astro's inline scripts, see the `security.csp` option, and
 * allowances for e.g. matomo and uploads to s3. Not worth maintaining while only trusted editors write content, and
 * rendering escapes it - reconsider when the site renders content from visitors, or embeds third-party scripts. Strict
 * transport security is ignored by browsers over plain http, e.g. in development.
 */
const securityHeaders = {
	"content-security-policy": "base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'",
	"referrer-policy": "strict-origin-when-cross-origin",
	"strict-transport-security": "max-age=31536000",
	"x-content-type-options": "nosniff",
};

/**
 * Calls the middleware of the cms, rather than letting its integration add it, so that health checks can skip it: it
 * loads the cms, on demand, which validates its configuration - and the liveness check must only reflect whether the
 * process can respond, see `/api/health/`.
 */
export const onRequest = defineMiddleware(async (context, next) => {
	if (isPathWithin(context.url.pathname, "/api/health")) {
		/** Overrides `routeRules`, see `astro.config.ts`. */
		context.cache.set(false);

		return next();
	}

	const response = (await handleCmsRequest(context, next)) as Response;

	/**
	 * Until the site is public, see `robots.txt`. Read directly rather than via `configs/env.config.ts`, which validates
	 * the whole environment on import - the value is inlined at build time, and validated by `astro.config.ts` then.
	 */
	if (import.meta.env.PUBLIC_APP_BOTS !== "enabled") {
		response.headers.set("x-robots-tag", "noindex");
	}

	for (const [name, value] of Object.entries(securityHeaders)) {
		response.headers.set(name, value);
	}

	return response;
});
