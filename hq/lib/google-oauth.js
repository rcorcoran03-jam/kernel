// Copied from the North Ventures Flight Deck build (drafts/flight-deck/lib/).
// Copied rather than imported because drafts/ is gitignored and never reaches
// the deploy. If you fix something here, fix it there too.
//
// The Google OAuth mechanics for a mailbox.
//
// Three things happen here and nothing else: build the URL a person is sent to, swap the code they
// come back with for a refresh token, and swap a refresh token for the access token a request
// needs. Everything is a function of its arguments with the fetcher injected, so all of it is
// checkable against asserted request shapes before any real client exists.
//
// The scopes are chosen to be the smallest set that does the job:
//
//   gmail.readonly  restricted — reads the mailbox. Free of Google review and of the annual CASA
//                   assessment *only* while the app's user type is Internal to a Workspace domain.
//   gmail.send      sensitive, not restricted. Sends the acknowledgement and the quote on thread.
//   openid email     identifies which mailbox was just connected, so the row can be matched to it.
//
// Deliberately not https://mail.google.com/ — full access, the largest review surface there is,
// and nothing here needs it. Also not gmail.modify: labelling mail in the customer's mailbox is a
// nice-to-have, and it is restricted, so it would be bought at the same price as reading.

// HQ reads and now also sends on thread. gmail.send is sensitive rather than
// restricted, so it adds no review surface beyond what gmail.readonly already
// costs. Still deliberately not gmail.modify or mail.google.com: labelling and
// deleting in the mailbox are nice-to-haves bought at the price of the largest
// review surface there is.
//
// Note for kernel-collective.com specifically: the domain is on Google
// Workspace, so this app can be marked Internal, and an Internal app is exempt
// from restricted-scope verification, from the annual CASA assessment, from
// the 100-test-user cap and from the 7-day refresh token expiry that applies
// to an External app left in Testing. A client on a personal Gmail has none of
// those exemptions, which is the case for an Email Worker transport instead.
//
// Adding this scope to an already connected mailbox does not widen it: Google
// grants what was consented to. Reconnect the mailbox from HQ to consent again.
//
// calendar.events.readonly (sensitive, not restricted) lets time capture see
// meetings with the people on a project. A mailbox connected before it was
// added keeps working for mail; meetings start once it is reconnected.
export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'openid',
  'email'
];

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

export class OAuthFailed extends Error {
  constructor(message, status = 0) { super(message); this.name = 'OAuthFailed'; this.status = status; }
}

/**
 * Where to send someone to authorise a mailbox.
 *
 * access_type=offline and prompt=consent are both load-bearing: without them Google may return no
 * refresh token at all, and a mailbox that connects and then stops working in an hour is a much
 * worse bug than one that never connects.
 */
export function authorizeUrl({ clientId, redirectUri, state, loginHint } = {}) {
  if (!clientId) throw new OAuthFailed('This mailbox has no OAuth client id yet.');
  if (!redirectUri) throw new OAuthFailed('No redirect URI was given.');
  const url = new URL(AUTH_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    ...(state ? { state } : {}),
    ...(loginHint ? { login_hint: loginHint } : {})
  }).toString();
  return url.toString();
}

async function postForm(endpoint, fields, fetcher) {
  const response = await fetcher(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString()
  });
  let payload = {};
  try { payload = await response.json(); } catch { /* an error with no body is still an error */ }
  if (!response.ok) {
    // Google's own words, which are usually the useful part: invalid_grant on a revoked token,
    // redirect_uri_mismatch when the client's redirect does not match to the character.
    const detail = payload?.error_description || payload?.error || `HTTP ${response.status}`;
    throw new OAuthFailed(`Google refused the token request: ${detail}`, response.status);
  }
  return payload;
}

/** Swap the code from the redirect for a refresh token. Run once per mailbox, at connect time. */
export async function exchangeCode({ clientId, clientSecret, code, redirectUri }, fetcher = fetch) {
  if (!clientId || !clientSecret) throw new OAuthFailed('This mailbox has no OAuth client configured.');
  if (!code) throw new OAuthFailed('No authorisation code was returned.');
  const payload = await postForm(TOKEN_ENDPOINT, {
    grant_type: 'authorization_code', code, client_id: clientId,
    client_secret: clientSecret, redirect_uri: redirectUri
  }, fetcher);
  if (!payload.refresh_token) {
    // Almost always means the account had already granted this client, so Google reissued without
    // a refresh token. Saying so is more use than "connected" followed by silence an hour later.
    throw new OAuthFailed(
      'Google returned no refresh token. Remove this app from the account’s third-party access '
      + 'and connect again, so consent is asked for afresh.');
  }
  return {
    refreshToken: payload.refresh_token,
    accessToken: payload.access_token ?? '',
    expiresIn: Number(payload.expires_in ?? 0),
    scope: payload.scope ?? ''
  };
}

/** Swap a refresh token for an access token. Run per request that needs one. */
export async function refreshAccessToken({ clientId, clientSecret, refreshToken }, fetcher = fetch) {
  if (!clientId || !clientSecret) throw new OAuthFailed('This mailbox has no OAuth client configured.');
  if (!refreshToken) throw new OAuthFailed('This mailbox has no refresh token; it needs connecting.');
  const payload = await postForm(TOKEN_ENDPOINT, {
    grant_type: 'refresh_token', client_id: clientId,
    client_secret: clientSecret, refresh_token: refreshToken
  }, fetcher);
  if (!payload.access_token) throw new OAuthFailed('Google returned no access token.');
  return { accessToken: payload.access_token, expiresIn: Number(payload.expires_in ?? 0) };
}
