import Link from "next/link";
import { NetlifyMark } from "@gitbud/ui/brand-logo";
import { getMessages } from "@/i18n/get-messages";

export function NetlifyBadge() {
  const { netlifyBadge } = getMessages();

  return (
    <Link
      href="https://www.netlify.com"
      target="_blank"
      rel="noopener noreferrer"
      className="text-link inline-flex items-center gap-1.5 no-underline"
    >
      {netlifyBadge.label}
      <NetlifyMark className="size-5" />
      Netlify
    </Link>
  );
}
