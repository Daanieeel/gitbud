import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { nextPollInterval } from "@/lib/deviceFlow";
import { brokenReasonOf, type BrokenReason } from "@/lib/githubAuth";
import { queryClient } from "@/lib/queryClient";
import { api } from "@/lib/tauri";
import type { DeviceCodeResponse, GitHubAccount } from "@/lib/types";

type DeviceFlowStatus = "waiting" | "denied" | "expired" | "error";

interface DeviceFlowState {
  code: DeviceCodeResponse;
  status: DeviceFlowStatus;
  error?: string;
}

interface GitHubState {
  accounts: GitHubAccount[];
  currentLogin: string | null;
  clientId: string | null;
  deviceFlow: DeviceFlowState | null;
  pollGeneration: number;

  // The account whose token is unusable (missing from the keychain, or rejected by GitHub).
  // Its queries stop and one "sign in again" state is shown instead of repeated errors. The
  // account itself is kept until the user removes it.
  brokenLogin: string | null;
  brokenReason: BrokenReason;
  markBroken: (login: string, reason: BrokenReason) => void;
  /** Starts the device-flow sign-in so the user can reconnect the broken account. */
  reauth: () => Promise<void>;

  init: () => Promise<void>;
  setClientId: (clientId: string) => Promise<void>;
  removeAccount: (login: string) => Promise<void>;
  /** Overrides the account's commit-attributable name/email — the same fields used to set
   * `user.name`/`user.email` when this account is the active identity. */
  updateAccountIdentity: (login: string, name: string, email: string) => Promise<void>;
  setCurrentLogin: (login: string | null) => void;

  startSignIn: () => Promise<void>;
  cancelSignIn: () => void;
  tryGhCli: () => Promise<boolean>;

  openSignIn: () => void;
}

export const useGitHubStore = create<GitHubState>((set, get) => ({
  accounts: [],
  currentLogin: null,
  clientId: null,
  deviceFlow: null,
  pollGeneration: 0,
  brokenLogin: null,
  brokenReason: "missing",

  markBroken: (login, reason) => set({ brokenLogin: login, brokenReason: reason }),
  openSignIn: () => void get().startSignIn(),
  reauth: () => get().startSignIn(),

  init: async () => {
    listenForRejectedTokens();
    const [storedAccounts, clientId] = await Promise.all([
      api.githubListAccounts(),
      api.githubGetClientId(),
    ]);
    const accounts = storedAccounts; // Temporary: stop aggressive pruning

    set({
      accounts,
      clientId,
      currentLogin: accounts.some((a) => a.login === get().currentLogin)
        ? get().currentLogin
        : (accounts[0]?.login ?? null),
    });
  },

  setClientId: async (clientId) => {
    await api.githubSetClientId(clientId);
    set({ clientId });
  },

  removeAccount: async (login) => {
    const accounts = await api.githubRemoveAccount(login);
    set({ accounts });
    if (get().brokenLogin === login) set({ brokenLogin: null });
    if (get().currentLogin === login) {
      set({ currentLogin: accounts[0]?.login ?? null });
    }
  },

  updateAccountIdentity: async (login, name, email) => {
    const accounts = await api.githubUpdateAccountIdentity(login, name, email);
    set({ accounts });
  },

  setCurrentLogin: (login) => set({ currentLogin: login }),

  startSignIn: async () => {
    const clientId = get().clientId;
    if (!clientId) return;
    const generation = get().pollGeneration + 1;
    set({ pollGeneration: generation });

    let code: DeviceCodeResponse;
    try {
      code = await api.githubStartDeviceFlow(clientId);
    } catch (err) {
      toast.error(String(err));
      return;
    }
    if (get().pollGeneration !== generation) return;
    set({ deviceFlow: { code, status: "waiting" } });

    const deadline = Date.now() + code.expires_in * 1000;
    let interval = code.interval;
    const poll = async () => {
      if (get().pollGeneration !== generation) return;
      if (Date.now() > deadline) {
        set({ deviceFlow: { code, status: "expired" } });
        return;
      }
      try {
        const result = await api.githubPollDeviceFlow(clientId, code.device_code);
        if (get().pollGeneration !== generation) return;
        if (result.status === "success") {
          set((s) => ({
            accounts: [
              ...s.accounts.filter((a) => a.login !== result.account.login),
              result.account,
            ],
            currentLogin: result.account.login,
            deviceFlow: null,
          }));
          signedIn(result.account.login);
          return;
        }
        if (result.status === "denied") {
          set({ deviceFlow: { code, status: "denied" } });
          return;
        }
        if (result.status === "expired") {
          set({ deviceFlow: { code, status: "expired" } });
          return;
        }
        interval = nextPollInterval(interval, result.interval);
        setTimeout(() => void poll(), interval * 1000);
      } catch (err) {
        set({ deviceFlow: { code, status: "error", error: String(err) } });
      }
    };
    setTimeout(() => void poll(), interval * 1000);
  },

  cancelSignIn: () => {
    set((s) => ({ pollGeneration: s.pollGeneration + 1, deviceFlow: null }));
  },

  tryGhCli: async () => {
    const account = await api.githubDetectGhCli().catch(() => null);
    if (!account) return false;
    set((s) => ({
      accounts: [...s.accounts.filter((a) => a.login !== account.login), account],
      currentLogin: account.login,
    }));
    signedIn(account.login);
    return true;
  },
}));

/** Clears the sign-in-again state for a freshly signed-in account and refetches what failed. */
function signedIn(login: string) {
  if (useGitHubStore.getState().brokenLogin === login) {
    useGitHubStore.setState({ brokenLogin: null });
  }
  void queryClient.invalidateQueries();
}

let listening = false;

/** The Rust client announces a token GitHub rejected (401) once, whichever request hit it. */
function listenForRejectedTokens() {
  if (listening) return;
  listening = true;
  void listen<{ login: string }>("github-auth-expired", (event) => {
    useGitHubStore.getState().markBroken(event.payload.login, "revoked");
  }).catch(() => {
    listening = false;
  });
}
