import { Client as ASCClient } from '@amityco/ts-sdk';

// One Amity login per page, shared by everything that logs the SDK's single global client in: this
// kit's provider, and apps' own code that reads live data where the kit isn't mounted.
//
// Each `Client.login` mints a new access token, and the SDK reconnects its realtime (MQTT) client
// whenever the token changes: it strips the old client's listeners and ends it. Two logins racing
// on one page (two providers mounting together, or the app's code and the kit's) therefore tear
// the connection down under live subscriptions, and a late call on the ended client throws
// "client disconnecting" with no listener to catch it, into React. So a login already done for
// this user is reused, and one in progress is waited for, never repeated.
//
// A separate entry (`@amityco/ui-kit-open-source/session`) with no component graph, so app code
// can use it without loading the kit. The in-flight login lives on `globalThis`, so the CJS and
// ESM builds, or two copies of this module, still share it.

type InFlight = { userId: string; promise: Promise<void> };

const KEY = Symbol.for('amity-uikit.login-in-flight');
const store = globalThis as unknown as Record<symbol, InFlight | null | undefined>;

/** Whether the SDK's client has an established session for `userId`. */
export function isLoggedIn(userId: string): boolean {
  try {
    const client = ASCClient.getActiveClient();
    return (
      client.sessionState === ('established' as Amity.SessionStates) &&
      client.userId === userId &&
      ASCClient.getCurrentUser()?.userId === userId
    );
  } catch {
    // No client yet.
    return false;
  }
}

/**
 * Runs `login` unless `userId` is already logged in, or a login for them is already running, in
 * which case it waits for that one. A failed login clears the way for the next caller to retry.
 */
export function loginOnce(userId: string, login: () => Promise<void>): Promise<void> {
  if (isLoggedIn(userId)) {
    return Promise.resolve();
  }
  const running = store[KEY];
  if (running?.userId === userId) {
    return running.promise;
  }
  const promise = login().finally(() => {
    if (store[KEY]?.promise === promise) {
      store[KEY] = null;
    }
  });
  store[KEY] = { userId, promise };
  return promise;
}

/**
 * A `sessionWillRenewAccessToken` handler for secure mode: renews with a fresh auth token, and
 * when fetching one fails, tells the SDK so it asks again later. Without that, one failed fetch
 * leaves the renewal unanswered, the token expires, and the SDK logs the client out.
 */
export function renewWithAuthToken(getAuthToken: () => Promise<string>) {
  return (renewal: Amity.AccessTokenRenewal): void => {
    getAuthToken().then(
      (authToken) => renewal.renewWithAuthToken(authToken),
      () => renewal.unableToRetrieveAuthToken(),
    );
  };
}
