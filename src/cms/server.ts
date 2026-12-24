import { type AssetStorage, type ContentWebhook, type ImageService, createCms } from "@acdh-oeaw/cms";
import { createRepositoryAssetStorage } from "@acdh-oeaw/cms/assets/repository";
import { createS3AssetStorage } from "@acdh-oeaw/cms/assets/s3";
import {
	type AuthOptions,
	type Authorizer,
	createAllowAllAuthorizer,
	createAllowlistAuthorizer,
	createCachedAuthorizer,
	createGitHubRepositoryAuthorizer,
	createRandomToken,
} from "@acdh-oeaw/cms/auth";
import { createDevelopmentAuthProvider } from "@acdh-oeaw/cms/auth/development";
import { createGitHubAuthProvider } from "@acdh-oeaw/cms/auth/github";
import { createImgproxyImageService } from "@acdh-oeaw/cms/images/imgproxy";
import { createSharpImageService } from "@acdh-oeaw/cms/images/sharp";
import { createGitHubWebhook } from "@acdh-oeaw/cms/webhooks/github";

import { env } from "#/configs/env.config.ts";
import { config } from "#/src/cms/config.ts";
import { searchIndex } from "#/src/cms/search.ts";
import { githubClient, githubStorage, storage } from "#/src/cms/storage.ts";

function createS3AssetStorageFromEnv(): AssetStorage | undefined {
	const { CMS_S3_ENDPOINT, CMS_S3_BUCKET, CMS_S3_ACCESS_KEY_ID, CMS_S3_SECRET_ACCESS_KEY } = env;

	if (
		CMS_S3_ENDPOINT == null ||
		CMS_S3_BUCKET == null ||
		CMS_S3_ACCESS_KEY_ID == null ||
		CMS_S3_SECRET_ACCESS_KEY == null
	) {
		if (env.CMS_ASSETS === "s3") {
			throw new Error(
				"S3 assets require CMS_S3_ENDPOINT, CMS_S3_BUCKET, CMS_S3_ACCESS_KEY_ID, and CMS_S3_SECRET_ACCESS_KEY.",
			);
		}

		return undefined;
	}

	const client = new Bun.S3Client({
		endpoint: CMS_S3_ENDPOINT,
		region: env.CMS_S3_REGION,
		bucket: CMS_S3_BUCKET,
		accessKeyId: CMS_S3_ACCESS_KEY_ID,
		secretAccessKey: CMS_S3_SECRET_ACCESS_KEY,
	});

	return createS3AssetStorage({ client, bucket: CMS_S3_BUCKET, prefix: env.CMS_S3_PREFIX });
}

/** Files uploaded to the repository stay readable after switching to s3, and vice versa when configured. */
const assetStorages = [
	createRepositoryAssetStorage({
		storage,
		path: config.collections.media.path,
		commitMessage: config.commitMessage,
	}),
	createS3AssetStorageFromEnv(),
].filter((assetStorage) => assetStorage != null);

/** Imgproxy when configured, and otherwise the site itself, with sharp - so images are always resized and converted. */
function createImageService(): ImageService {
	const { IMGPROXY_BASE_URL, IMGPROXY_KEY, IMGPROXY_SALT } = env;

	if (IMGPROXY_BASE_URL != null) {
		return createImgproxyImageService({
			baseUrl: IMGPROXY_BASE_URL,
			key: IMGPROXY_KEY,
			salt: IMGPROXY_SALT,
			allowUnsigned: import.meta.env.DEV,
		});
	}

	return createSharpImageService({
		/**
		 * Besides the package's own sizes, every size in the `widths` of a `CmsImage` must be listed, e.g. 192 and 384 for
		 * a 12rem logo at 1x and 2x - and 1200 × 630 for sharing images, see `sharing-image.ts`. Others throw.
		 */
		sizes: [160, 192, 384, 630, 1200, 2560],
	});
}

function createAuthorizer(): Authorizer {
	if (env.CMS_ADMIN_USERS != null) {
		return createAllowlistAuthorizer({ editors: env.CMS_ADMIN_USERS });
	}

	if (githubClient != null) {
		/** Roles are checked on every request, so github's answer is reused for a few minutes. */
		return createCachedAuthorizer(createGitHubRepositoryAuthorizer(githubClient), { ttl: 5 * 60 * 1000 });
	}

	throw new Error("Signing in with GitHub requires either CMS_ADMIN_USERS, or `github` storage.");
}

function createAuth(): AuthOptions {
	const mode = env.CMS_AUTH ?? (import.meta.env.DEV ? "development" : "github");

	/** Signs in anyone, so the cms refuses it outside of `astro dev`. */
	if (mode === "development") {
		return {
			provider: createDevelopmentAuthProvider(),
			authorizer: createAllowAllAuthorizer(),
			/** A fixed secret costs nothing here, and keeps sessions across dev server restarts. */
			secret: env.CMS_SESSION_SECRET ?? "development-only-session-secret-not-for-production",
		};
	}

	/** In development, a random secret only means signing in again after a restart. */
	const secret = env.CMS_SESSION_SECRET ?? (import.meta.env.DEV ? createRandomToken() : undefined);

	if (secret == null) {
		throw new Error("The admin ui requires CMS_SESSION_SECRET.");
	}

	if (env.CMS_GITHUB_OAUTH_CLIENT_ID == null || env.CMS_GITHUB_OAUTH_CLIENT_SECRET == null) {
		throw new Error("Signing in with GitHub requires CMS_GITHUB_OAUTH_CLIENT_ID and CMS_GITHUB_OAUTH_CLIENT_SECRET.");
	}

	return {
		provider: createGitHubAuthProvider({
			clientId: env.CMS_GITHUB_OAUTH_CLIENT_ID,
			clientSecret: env.CMS_GITHUB_OAUTH_CLIENT_SECRET,
		}),
		authorizer: createAuthorizer(),
		secret,
	};
}

/** Announces pushes to the content repository, at `/api/webhooks/github`. */
const webhooks: Record<string, ContentWebhook> =
	githubStorage != null && env.REVALIDATION_WEBHOOK_SECRET != null
		? { github: createGitHubWebhook({ storage: githubStorage, secret: env.REVALIDATION_WEBHOOK_SECRET }) }
		: {};

export const cms = createCms({
	config,
	baseUrl: env.PUBLIC_APP_BASE_URL,
	storage,
	assets: { storages: assetStorages, uploadTo: env.CMS_ASSETS },
	/** A function, so that a misconfigured admin ui does not take down the public site. */
	auth: createAuth,
	images: createImageService(),
	search: searchIndex,
	webhooks,
	maxUploadSize: env.CMS_MAX_UPLOAD_SIZE * 1024 * 1024,
});
