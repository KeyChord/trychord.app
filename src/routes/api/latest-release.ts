import { createFileRoute } from "@tanstack/react-router";
import { gitConfig } from "@/lib/shared";

// The updater feed of the release the site's download links point to, so the version shown is
// the one people get. The site deploys separately from Chord's releases, so the Worker reads it
// per request instead of the build baking it in.
const feedUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}/releases/latest/download/latest.json`;

// GitHub's download CDN already trails a new release by a few minutes.
const maxAgeSeconds = 300;

async function fetchLatestVersion() {
  const response = await fetch(feedUrl, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`${feedUrl} answered ${response.status}`);
  }
  const { version } = (await response.json()) as { version?: unknown };
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+/.test(version)) {
    throw new Error(`${feedUrl} has no version: ${JSON.stringify(version)}`);
  }
  return version;
}

export const Route = createFileRoute("/api/latest-release")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // Keyed on the path alone, so a query string can't skip the cache.
        const key = new Request(new URL("/api/latest-release", request.url));
        // The zone's cache in the Workers runtime. TypeScript sees the DOM's CacheStorage, which
        // has no `default`, and other runtimes (such as the prerender) may lack it.
        const cache =
          typeof caches === "undefined"
            ? undefined
            : (caches as CacheStorage & { default?: Cache }).default;
        const cached = await cache?.match(key);
        if (cached) return cached;

        let version: string;
        try {
          version = await fetchLatestVersion();
        } catch (error) {
          console.error(error);
          return Response.json(
            { error: "Couldn't read the latest release" },
            { status: 502, headers: { "Cache-Control": "no-store" } },
          );
        }

        const response = Response.json(
          { version },
          { headers: { "Cache-Control": `public, max-age=${maxAgeSeconds}` } },
        );
        await cache?.put(key, response.clone());
        return response;
      },
    },
  },
});
