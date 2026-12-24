import type { ContentStorage } from "@acdh-oeaw/cms";
import { createFilesystemStorage } from "@acdh-oeaw/cms/storage/filesystem";
import {
	type GitHubClient,
	type GitHubStorage,
	type TokenProvider,
	createAppTokenProvider,
	createGitHubClient,
	createGitHubStorage,
	createStaticTokenProvider,
} from "@acdh-oeaw/cms/storage/github";

import { env } from "#/configs/env.config.ts";

function createGitHubTokenProvider(): TokenProvider {
	const { CMS_GITHUB_APP_ID, CMS_GITHUB_APP_INSTALLATION_ID, CMS_GITHUB_APP_PRIVATE_KEY, CMS_GITHUB_TOKEN } = env;

	if (CMS_GITHUB_APP_ID != null && CMS_GITHUB_APP_INSTALLATION_ID != null && CMS_GITHUB_APP_PRIVATE_KEY != null) {
		return createAppTokenProvider({
			baseUrl: env.CMS_GITHUB_API_URL,
			appId: CMS_GITHUB_APP_ID,
			installationId: CMS_GITHUB_APP_INSTALLATION_ID,
			privateKey: CMS_GITHUB_APP_PRIVATE_KEY,
		});
	}

	if (CMS_GITHUB_TOKEN != null) {
		return createStaticTokenProvider(CMS_GITHUB_TOKEN);
	}

	throw new Error(
		"GitHub storage requires either CMS_GITHUB_APP_ID, CMS_GITHUB_APP_INSTALLATION_ID, and CMS_GITHUB_APP_PRIVATE_KEY, or CMS_GITHUB_TOKEN.",
	);
}

function createGitHubClientFromEnv(): GitHubClient {
	if (env.CMS_GITHUB_REPOSITORY == null) {
		throw new Error("GitHub storage requires CMS_GITHUB_REPOSITORY.");
	}

	return createGitHubClient({
		baseUrl: env.CMS_GITHUB_API_URL,
		repository: env.CMS_GITHUB_REPOSITORY,
		auth: createGitHubTokenProvider(),
		onRateLimitWarning(status) {
			// oxlint-disable-next-line no-console
			console.warn(
				`GitHub rate limit is running low: ${String(status.remaining)} of ${String(status.limit)} requests left until ${status.resetAt.toISOString()}.`,
			);
		},
	});
}

function getStorageMode(): "filesystem" | "github" {
	const mode = env.CMS_STORAGE ?? (import.meta.env.DEV ? "filesystem" : undefined);

	if (mode == null) {
		throw new Error(
			'CMS_STORAGE must be set for a production server: "github" for the content repository, or "filesystem" to deliberately use the content/ directory of the server\'s working tree, e.g. for tests.',
		);
	}

	return mode;
}

const storageMode = getStorageMode();

/** Authenticated as the server, with access to the content repository - only for `github` storage. */
export const githubClient: GitHubClient | undefined =
	storageMode === "github" ? createGitHubClientFromEnv() : undefined;

/** Set for `github` storage only, which can determine what changed between revisions, e.g. for the push webhook. */
export const githubStorage: GitHubStorage | undefined =
	githubClient != null ? createGitHubStorage({ client: githubClient }) : undefined;

/** Filesystem storage reads the `content/` directory of the checkout the server is started from. */
export const storage: ContentStorage = githubStorage ?? createFilesystemStorage({ root: process.cwd() });
