# Security notes

The refresh token is an `httpOnly`, `SameSite=Lax` cookie. The access token is
currently held in browser `localStorage` for its 15-minute lifetime so Socket.IO
can authenticate its handshake. Any XSS can therefore impersonate the user until
that access token expires; it cannot read the refresh token. Deploy only over HTTPS,
maintain a strict Content Security Policy, and treat every HTML injection bug as an
account-security issue.

Production requires non-empty `JWT_SECRET`, `JWT_REFRESH_SECRET`,
`INTERNAL_API_SECRET`, database, Redis, and provider credentials. Do not commit a
real `.env` file or populate `k8s/config.yaml` with real secret values.
