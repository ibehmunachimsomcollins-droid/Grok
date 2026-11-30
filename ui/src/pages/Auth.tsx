import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "@/lib/router";
import { authApi } from "../api/auth";
import { healthApi } from "../api/health";
import { describeError } from "../api/errors";
import { CloudSignIn } from "@/components/CloudSignIn";
import { clearCloudSignInAttempt } from "@/lib/cloud-sign-in";
import { tenantSignInReturnPath } from "@/lib/cloudLinks";
import { queryKeys } from "../lib/queryKeys";
import { getRememberedInvitePath } from "../lib/invite-memory";
import { Button } from "@/components/ui/button";
import { PaperclipLoading } from "@/components/AnimatedPaperclipIcon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { QueryErrorState, useQueryView } from "../components/QueryView";

export function AuthPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = "auth-error";

  const nextPath = useMemo(
    () => tenantSignInReturnPath(searchParams.get("next") || getRememberedInvitePath() || "/"),
    [searchParams],
  );
  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: () => healthApi.get(),
  });
  const sessionQuery = useQuery({
    queryKey: queryKeys.auth.session,
    queryFn: () => authApi.getSession(),
  });
  const { data: session, isLoading: isSessionLoading, error: sessionError } = sessionQuery;
  // One boot-time answer for the sign-in page: an outage stays on the loading
  // screen, and a no-data failure gets readable copy with Retry instead of a
  // raw error line so a transient blip cannot be mistaken for self-hosted mode.

  const bootError = healthQuery.error ?? sessionError;

  const bootRefetching = healthQuery.isFetching || sessionQuery.isFetching;

  useEffect(() => {
    if (session) {
      clearCloudSignInAttempt();
      navigate(nextPath, { replace: true });
    }
  }, [session, navigate, nextPath]);

  const mutation = useMutation({
    mutationFn: async () => {
      // Password-only sign-in: the owner account is seeded at boot with the
      // GROK_PASSWORD passphrase. The email is fixed and never typed.
      await authApi.signInEmail({ email: "owner@grok.local", password });
    },
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.auth.session });
      await queryClient.invalidateQueries({ queryKey: queryKeys.health });
      await queryClient.resetQueries({ queryKey: queryKeys.companies.all });
      navigate(nextPath, { replace: true });
    },
    onError: (err) => {
      setError(describeError(err).body);
    },
  });

  const canSubmit = password.length > 0;

  if (healthQuery.isLoading || isSessionLoading || session) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <PaperclipLoading className="min-h-0" />
      </div>
    );
  }
  // A health/session failure must not be mistaken for a self-hosted instance.
  if (bootError) {
    return (
      <QueryErrorState
        size="panel"
        className="p-6"
        error={bootError}
        action="check sign-in"
        onRetry={() => {
          void healthQuery.refetch();
          void sessionQuery.refetch();
        }}
        retrying={bootRefetching}
      />
    );
  }

  if (healthQuery.data?.cloud) {
    return <CloudSignIn cloud={healthQuery.data.cloud} returnTo={nextPath} />;
  }

  return (
    <div className="fixed inset-0 flex bg-background">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      {/* Centered card — password only */}
      <div className="w-full flex flex-col overflow-y-auto">
        <div className="w-full max-w-md mx-auto my-auto px-8 py-12">
          <div className="mb-8 flex flex-col items-center text-center">
            <div className="mb-3 text-4xl" aria-hidden="true">🤖</div>
            <h1 className="text-xl font-semibold">Grok</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Enter your passcode to continue.
            </p>
          </div>

          <form
            className="mt-6 space-y-4"
            method="post"
            action="/api/auth/sign-in/email"
            onSubmit={(event) => {
              event.preventDefault();
              if (mutation.isPending) return;
              if (!canSubmit) {
                setError("Please enter your passcode.");
                return;
              }
              mutation.mutate();
            }}
          >
            <div>
              <label htmlFor="password" className="text-xs text-muted-foreground mb-1 block">Passcode</label>
              <input
                id="password"
                name="password"
                className="w-full rounded-md border border-border bg-transparent px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/50"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
                aria-required="true"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                autoFocus
              />
            </div>
            {error && (
              <p id={errorId} role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={mutation.isPending}
              aria-disabled={!canSubmit || mutation.isPending}
              className={`w-full ${!canSubmit && !mutation.isPending ? "opacity-50" : ""}`}
            >
              {mutation.isPending ? "Working…" : "Sign In"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
