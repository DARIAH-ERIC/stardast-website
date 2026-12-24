import { cacheKeyQueryParams as cmsCacheKeyQueryParams } from "@acdh-oeaw/cms/astro";

import { newsletterStatusParam } from "#/src/lib/newsletter/status.ts";

/**
 * The only query parameters in cache keys, so that e.g. `/news?x=1` is served from the cache entry of `/news`, rather
 * than filling the cache with copies of it. Every parameter which the site reads must be listed - otherwise a page
 * would be served from the cache as if it were not set. `tests/cache.test.ts` checks this.
 *
 * Responses which are never cached count too, since the cache is looked up before they are rendered: e.g. `?preview`
 * must not be served the cached public page.
 */
export const cacheKeyQueryParams = [
	/** Public pages. */
	"category",
	"involvement",
	newsletterStatusParam,
	"page",
	/** Search, which is never cached. */
	"q",
	"type",
	/** The cms: previews, the admin ui, its api, and image variants. */
	...cmsCacheKeyQueryParams,
] as const;
