import type { Metadata } from "next";
import Link from "next/link";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { getMessages } from "@/i18n/get-messages";
import { getReleases, type GitHubRelease } from "@/lib/releases";
import { RELEASES_URL, siteUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: "Changelog · GitBud",
  alternates: {
    canonical: `${siteUrl}/changelog/`,
  },
};

/** The release workflow adds the download links below a rule, which the page has no use for. */
function notesOf(release: GitHubRelease): string {
  const notes = (release.body ?? "").split(/^---$/m)[0].trim();
  return notes.startsWith("See the assets below") ? "" : notes;
}

async function toHtml(markdown: string): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(markdown);
  return String(file);
}

export default async function ChangelogPage() {
  const { changelog } = getMessages();
  const releases = await Promise.all(
    (await getReleases()).map(async (release) => ({
      tag: release.tag_name,
      href: release.html_url,
      date: release.published_at,
      html: await toHtml(notesOf(release) || changelog.noNotes),
    })),
  );

  return (
    <main className="frame pt-32 pb-24 sm:pt-40">
      <h1 className="section-title">{changelog.title}</h1>
      <p className="mt-5 text-lg">{releases.length > 0 ? changelog.text : changelog.empty}</p>
      {releases.length === 0 && (
        <Link href={RELEASES_URL} className="text-link mt-4 inline-block">
          {changelog.link}
        </Link>
      )}
      <ol className="mt-14 flex flex-col gap-2">
        {releases.map((release) => (
          <li
            key={release.tag}
            className="tone grid gap-x-8 gap-y-3 rounded-xl p-6 lg:grid-cols-12 lg:p-8"
          >
            <div className="lg:col-span-3">
              <h2 className="text-2xl font-semibold tracking-tight tabular-nums">
                {release.tag.replace(/^v/, "")}
              </h2>
              {release.date && (
                <time dateTime={release.date} className="text-muted-foreground mt-1 block">
                  {new Date(release.date).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                </time>
              )}
            </div>
            <div
              className="changelog-notes min-w-0 lg:col-span-7"
              // Release notes of this project's own repository, and remark drops raw HTML.
              dangerouslySetInnerHTML={{ __html: release.html }}
            />
            <Link
              href={release.href}
              className="text-link self-start lg:col-span-2 lg:justify-self-end"
            >
              {changelog.link}
            </Link>
          </li>
        ))}
      </ol>
    </main>
  );
}
