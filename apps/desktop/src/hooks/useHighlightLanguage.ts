import { useEffect, useState } from "react";
import { ensureLanguageLoaded, languageForPath } from "@gitbud/ui/highlight";

/** The highlight grammar for a file, once it is loaded. `undefined` renders as plain text. */
export function useHighlightLanguage(path: string): string | undefined {
  const [ready, setReady] = useState<string>();
  const language = languageForPath(path);

  useEffect(() => {
    let cancelled = false;
    const loaded = ensureLanguageLoaded(language) ?? Promise.resolve();
    void loaded.then(() => !cancelled && setReady(language));
    return () => {
      cancelled = true;
    };
  }, [language]);

  return ready === language ? language : undefined;
}
