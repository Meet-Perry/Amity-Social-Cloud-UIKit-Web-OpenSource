import { Client } from '@amityco/ts-sdk';

import { isLoggedIn, loginOnce, renewWithAuthToken } from '.';

jest.mock('@amityco/ts-sdk', () => ({
  Client: { getActiveClient: jest.fn(), getCurrentUser: jest.fn() },
}));

const getActiveClient = Client.getActiveClient as jest.Mock;
const getCurrentUser = Client.getCurrentUser as jest.Mock;

const session = (state: string, userId = '53') => {
  getActiveClient.mockReturnValue({ sessionState: state, userId });
  getCurrentUser.mockReturnValue({ userId });
};

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as Record<symbol, unknown>)[Symbol.for('amity-uikit.login-in-flight')] = null;
});

describe('loginOnce', () => {
  it('runs one login for callers that arrive while it is in progress', async () => {
    session('notLoggedIn');
    let finish = () => {};
    const login = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));

    const first = loginOnce('53', login);
    const second = loginOnce('53', login);
    finish();
    await Promise.all([first, second]);

    expect(login).toHaveBeenCalledTimes(1);
  });

  it('skips the login when the user already has a session', async () => {
    session('established');
    const login = jest.fn(async () => {});

    await loginOnce('53', login);

    expect(login).not.toHaveBeenCalled();
  });

  it('lets the next caller retry after a login fails', async () => {
    session('notLoggedIn');
    const failing = jest.fn(async () => {
      throw new Error('401');
    });
    await expect(loginOnce('53', failing)).rejects.toThrow('401');

    const retry = jest.fn(async () => {});
    await loginOnce('53', retry);

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('does not share a login with another user', async () => {
    session('notLoggedIn');
    const login = jest.fn(() => new Promise<void>(() => {}));

    loginOnce('53', login);
    loginOnce('54', login);

    expect(login).toHaveBeenCalledTimes(2);
  });
});

it('is not logged in before a client exists', () => {
  getActiveClient.mockImplementation(() => {
    throw new Error('There is no active client');
  });
  expect(isLoggedIn('53')).toBe(false);
});

describe('renewWithAuthToken', () => {
  const renewal = () => ({
    renew: jest.fn(),
    renewWithAuthToken: jest.fn(),
    unableToRetrieveAuthToken: jest.fn(),
    renewWithAuthSignature: jest.fn(),
    unableToRetrieveAuthSignature: jest.fn(),
  });

  it('renews with a fresh auth token', async () => {
    const r = renewal();
    renewWithAuthToken(async () => 'token')(r);
    await new Promise(process.nextTick);
    expect(r.renewWithAuthToken).toHaveBeenCalledWith('token');
  });

  it('tells the SDK to ask again when the token cannot be fetched', async () => {
    const r = renewal();
    renewWithAuthToken(async () => {
      throw new Error('network');
    })(r);
    await new Promise(process.nextTick);
    expect(r.unableToRetrieveAuthToken).toHaveBeenCalledTimes(1);
    expect(r.renewWithAuthToken).not.toHaveBeenCalled();
  });
});
