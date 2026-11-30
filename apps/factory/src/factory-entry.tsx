import {
  createMemo,
  createSignal,
  Errored,
  Loading,
  lazy,
  Match,
  onCleanup,
  Show,
  Switch,
} from "solid-js";
import { defaultDesktopBackgroundKey } from "#interface-domain/background";
import { loadBootstrap } from "./bootstrap/client";
import { plainErrorMessage } from "./command-error";
import { projectIDFromPathname, readCachedDesktopBackground } from "./desktop/background-cache";
import { MCPAuthorization, mcpAuthorizationQuery } from "./mcp/authorization";
import { SignIn } from "./sign-in";
import { resolvedTheme } from "./theme";

const AuthenticatedFactory = lazy(async () => ({
  default: (await import("./factory")).AuthenticatedFactory,
}));

export function Factory() {
  resolvedTheme();
  const authorization = mcpAuthorizationQuery(window.location.href);
  const bootstrap = createMemo(() => loadBootstrap());
  const [error, setError] = createSignal("");
  let bootBackoffMS = 1_500;
  const authenticated = () => {
    const value = bootstrap();
    return value?.session ? { ...value, session: value.session } : undefined;
  };
  const opening = (message?: () => string, retry?: () => void) => {
    if (retry) {
      const delay = bootBackoffMS;
      bootBackoffMS = Math.min(bootBackoffMS * 2, 10_000);
      const timer = setTimeout(retry, delay);
      onCleanup(() => clearTimeout(timer));
    }
    const cachedBackground =
      readCachedDesktopBackground(projectIDFromPathname(window.location.pathname)) ??
      defaultDesktopBackgroundKey;
    return (
      <main class="loading" data-background={cachedBackground}>
        <h1 class="sr-only">Open Software Factory</h1>
        <Show when={message} fallback={<span>Opening Factory</span>}>
          <div class="loading-error">
            <p role="alert">{message?.()}</p>
            <p role="status">Reconnecting automatically…</p>
          </div>
        </Show>
      </main>
    );
  };
  return (
    <Errored
      fallback={(cause, retry) =>
        opening(() => {
          const error = cause();
          return plainErrorMessage(
            error instanceof Error && error.message ? error.message : "Factory could not open.",
          );
        }, retry)
      }
    >
      <Loading fallback={opening()}>
        <Switch>
          <Match when={!bootstrap()?.session}>
            <SignIn
              companySignIn={bootstrap()?.identity.companySignIn ?? false}
              error={error()}
              setError={setError}
              background={
                bootstrap()?.uiPreference.desktopBackgroundKey ?? defaultDesktopBackgroundKey
              }
            />
          </Match>
          <Match when={authenticated()}>
            {(value) =>
              authorization ? (
                <MCPAuthorization query={authorization} userName={value().session.user.name} />
              ) : (
                <AuthenticatedFactory {...value()} />
              )
            }
          </Match>
        </Switch>
      </Loading>
    </Errored>
  );
}
