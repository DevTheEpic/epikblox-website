# Email verification

Account → Email sends an 8-digit code to the requested inbox. The current password is required. Enter that code in Account within 15 minutes; only then can the address be used with the existing password on Login. Username login continues to work. Pending changes keep the previous verified email active until the replacement is verified.

## Production sender setup

Configure these **server-side Cloudflare Worker settings** for `epikblox-website`; never add API keys to public assets or commit them:

- `RESEND_API_KEY`: a Resend API key with sending permission, stored as a Worker secret.
- `EMAIL_FROM`: a plain sender address on a domain verified for sending in Resend, such as `accounts@your-domain.example`, stored as a Worker variable.
- The existing `MULTIPLAYER_SECRET` also protects verification code hashes. Optionally configure a separate `EMAIL_VERIFICATION_SECRET` secret of at least 32 characters. Changing this secret invalidates pending codes, but keeps verified addresses.

Alternatively, configure Cloudflare Email Service with a verified sending domain and a `send_email` binding named `EMAIL`, plus `EMAIL_FROM` and the verification secret. The binding takes priority over Resend. Existing Email Routing destinations alone are insufficient for arbitrary account inboxes.

The checked-in sender is `onboarding@resend.dev` for initial testing. Resend limits this sender to the Resend account owner's inbox. To enable mail for all players, replace `EMAIL_FROM` in `wrangler.jsonc` with an address from a verified domain. The API key alone does not remove that restriction.

## Two-factor authentication and resets

Account → Two-factor authentication supports standard 6-digit, 30-second authenticator codes (TOTP/SHA-1), manual setup keys, authenticator links, and eight single-use recovery codes. Verify an email first, then enter the current password to set up the authenticator and confirm one code before activation. Login accepts a fresh authenticator code or an unused recovery code. Sensitive email changes and disabling two-factor authentication require the password and a second factor.

Authenticator secrets are encrypted with AES-GCM using `ACCOUNT_SECURITY_SECRET`, or the existing `MULTIPLAYER_SECRET` if no dedicated account secret is set. **Keep this encryption secret stable.** Rotating it without migrating encrypted secrets prevents existing authenticators from being decrypted; unused recovery codes still work. Changing the email verification secret only invalidates pending email codes.

Password reset emails contain a 256-bit random token in the URL fragment, expire after one hour, and do not reveal whether an address has an account. Reset links are single-use and require the email still to be verified on the same account. A successful reset invalidates all sessions and outstanding reset links, email codes, and authenticator setups; it preserves enabled two-factor authentication. Credential versions also reject sessions issued by a login that raced with a password reset or authenticator change.

The logo in account emails is the original yellow EpikBlox logo, stored at `/assets/branding/epikblox-original.png`. Badge provenance is recorded in `/assets/badges/classic/sources.json`. Friends and requests use authenticated EpikBlox database records and classic avatar tiles; they do not depend on Roblox servers or copied proprietary backend code.

The Worker accepts a send as successful only after the provider returns a message ID. It does not return codes or record verification without a valid code. A provider accepting a message is not confirmation of inbox delivery; inspect delivery logs and test an inbox you control before announcing that verification is ready.

## Checks

1. Open Account while logged in. Request a code using your own inbox and current password.
2. Confirm delivery, enter the code, and see the verified email in Account.
3. Log out, then log in using that email and the same password.
4. A wrong/expired code, another account's code, and an already-used code must fail. An unverified address must not work for login.

Codes expire after 15 minutes and allow at most five attempts. Sends have a 60-second account cooldown and hourly account, address, and network limits. Username and verified-email login share account throttling. A unique partial database index prevents one verified address belonging to multiple accounts. The account email endpoint is private; public profiles and `/api/me` do not include it.

Provider references: https://resend.com/docs/api-reference/emails/send-email and https://developers.cloudflare.com/email-service/api/send-emails/workers-api/
