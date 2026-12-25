import { useEffect, useState } from "react";
import { Input } from "@gitbud/ui/input";
import { api } from "@/lib/tauri";
import { useGitHubStore } from "@/store/useGitHubStore";
import { SettingRow, SettingsCard } from "../layout";
import { ProfileList } from "../ProfileList";

export function AccountsPage() {
  const [host, setHost] = useState("github.com");
  const clientId = useGitHubStore((s) => s.clientId);
  const setClientId = useGitHubStore((s) => s.setClientId);

  useEffect(() => {
    void api.githubGetHost().then(setHost);
  }, []);

  return (
    <>
      <SettingsCard ids={["profiles"]}>
        <SettingRow id="profiles" />
        <ProfileList />
      </SettingsCard>
      <SettingsCard title="GitHub" ids={["github-host", "github-client-id"]}>
        <SettingRow id="github-host">
          <Input
            aria-label="GitHub host"
            className="h-8 w-56"
            placeholder="github.com"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            onBlur={() => void api.githubSetHost(host || "github.com")}
          />
        </SettingRow>
        <SettingRow id="github-client-id">
          <Input
            aria-label="GitHub OAuth client ID"
            className="h-8 w-56"
            placeholder="(none set)"
            value={clientId ?? ""}
            onChange={(e) => void setClientId(e.target.value)}
          />
        </SettingRow>
      </SettingsCard>
    </>
  );
}
