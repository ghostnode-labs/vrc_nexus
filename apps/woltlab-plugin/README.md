# VRC Nexus – VRChat for WoltLab Suite

Package `com.ghostnode.vrcnexus` for **WoltLab Suite Core 6.x** (free, no paid apps needed).

| BBCode | Example |
|---|---|
| `[vrcworld]` | `[vrcworld]wrld_…[/vrcworld]` or `[vrcworld]https://vrchat.com/home/world/wrld_…[/vrcworld]` |
| `[vrcavatar]` | `[vrcavatar]avtr_…[/vrcavatar]` |
| `[vrcgroup]` | `[vrcgroup]grp_…[/vrcgroup]` |
| `[gnposter]` (1.3.0) | `[gnposter]my-poster[/gnposter]` or `[gnposter=jpg]my-poster[/gnposter]` – GhostNode VRChat poster image |

Renders an info card with link to vrchat.com. Works in every editor of the Core (articles, comments, profiles) and in apps such as the forum.

**Optional details** (name, author, image, capacity, visits …): ACP → Configuration → Options → Messages → *VRC Nexus* → *Info source*. Enter an HTTPS address that returns JSON for `?kind=world|avatar|group&id=…`:

```json
{ "name": "…", "author": "…", "image": "https://…", "description": "…", "capacity": 32, "visits": 1234, "favorites": 56, "members": 0 }
```

Answers are cached (default 60 minutes) in `cache/vrcnexus_*.json`. Without an info source the cards show ID and link only – no requests to VRChat are made by the forum.

### New in 1.3.0

- **Poster BBCode `[gnposter]slug[/gnposter]`** (own editor button "GhostNode poster"): embeds the VRChat poster image `<website>/p.php/<slug>.png` (`[gnposter=jpg]…` for `.jpg`) as a lazy-loaded `<img>` with alt text, linked to the full image (`rel="nofollow ugc noopener"`). The slug is validated strictly (`^[a-z0-9][a-z0-9_-]{0,63}$`, lower-cased like the website does); anything else is shown as escaped text. The base address is the existing option *Address of the GhostNode website* (fallback `https://ghostnode-labs.dev`). The forum itself never requests the image, the visitor's browser does.
- **Box "GhostNode events"** (sidebar box, like "In VRChat right now"; place it under ACP → Appearance → Boxes): the next public events of the GhostNode website. A new cronjob (every 15 minutes) calls `GET <website>/api.php?r=calendar&days=N` with a **read-only API key** (`gnk_…`, `Authorization: Bearer`) and writes `cache/vrcnexus_calendar.json`; the box only reads that file – no HTTP on page views. Options under ACP → Configuration → Options → Users → *GhostNode link* → *GhostNode events*: API key, time range (1–60 days, default 14), maximum entries (1–20, default 5).
  - The key is stored encrypted: you enter `gnk_…`, the next cronjob run replaces it with a `v1:…` value (AES-256-GCM with `SIGNATURE_SECRET`, own key label). Until then it is plain in the option.
  - Only public events: create the key on the website with only the right "Read", preferably for an account without special calendar rights (the website decides what a key sees – the forum asks for no private scope and additionally drops every entry flagged private or non-public). Responses are re-validated (types, lengths, dates), limited to 20 entries; on timeout, HTTP error or bad JSON the old cache stays.
- **GhostNode marker in posts**: members with a valid GhostNode link get a small ghost icon "GhostNode" in the post author sidebar (template listener `messageSidebar` / `afterUserTitle`, checked in WoltLab 6.0 and 6.2), plus a green "in VRChat right now" dot if they released their online status and it is fresh. Data comes from one cached map (`VrcNexusMarkerCacheBuilder`, reset by the presence cronjob and on link/unlink), loaded once per request – no query per post, no HTTP.
- Update from 1.0.x, 1.1.x and 1.2.x (1.2.0 also gets the 1.2.1 login button fix): data stays; only the PIPs that changed are re-imported.
- Tests: `php apps/woltlab-plugin/tests/extras_test.php` (poster slug/escaping/URLs, calendar parsing/limits/cache/timeouts/private entries, key encryption, marker batching, package blocks, language keys; with `WOLTLAB_XSD=<folder with the XSDs>` also `xmllint` on all XML).

### New in 1.2.1

- Fix: the "Mit GhostNode anmelden" button now also appears on WoltLab 6.1/6.2 (login and registration page, template `thirdPartySsoButtons`); 6.0 keeps the button on the login page.

### New in 1.2.0

- **Login with GhostNode** ("Mit GhostNode anmelden"): log in or register with the GhostNode account (OpenID Connect against the GhostNode website). Off by default – see *Login with GhostNode (1.2.0)* below for setup.
- **BBCodes in every editor, incl. "About me" and signatures.** `[vrcworld]`, `[vrcavatar]` and `[vrcgroup]` now have editor buttons (icon + label, German and English). The "About me" field and signatures are rendered by WoltLab's normal HTML output (`MessageUserOptionOutput` → `HtmlOutputProcessor`), so the BBCodes work there as soon as the button exists. They are allowed by default; an administrator can still forbid them per user group (*user.message.disallowedBBCodes*, *user.signature.disallowedBBCodes*).
- **Profile card instead of a bare link.** The VRChat profile field shows a compact card: icon, "VRChat", the shortened user ID and the button "Open profile on VRChat ↗". If the member linked a GhostNode account and released it, the VRChat name and an "in VRChat right now" marker are added from the local cache (`wcf1_vrcnexus_link`). The forum never contacts VRChat.
- **New optional profile field "VRChat group"** (`grp_…` ID or `https://vrchat.com/home/group/grp_…`, strict validation), shown as a group card; name and image come from the configured info source, otherwise ID and link.
- Cards: all values HTML-encoded, links always rebuilt to `https://vrchat.com/home/…` with `rel="nofollow ugc noopener"`; at most 8 uncached info-source requests per page view.
- Fix: cards used `TemplateEngine::render()`, which WoltLab 6.0 does not have – now `fetch()`.
- Update from 1.1.x keeps all data; only files, templates, language, BBCodes and user options are re-imported.
- Tests: `php apps/woltlab-plugin/tests/profile_test.php` (with `WOLTLAB_XSD=<folder with the 6.0 XSDs>` also runs `xmllint --schema` on all XML).

## VRChat profile field (1.1.0)

User option **VRChat** (category *Contact*): members may enter their VRChat user ID (`usr_…`) or their vrchat.com profile link – optional, empty by default. The profile shows a link to the VRChat profile (`rel="nofollow ugc"`). Visibility and editability follow the usual WoltLab settings for profile fields (ACP → Users → User options).

## Linking with GhostNode accounts (1.1.0)

Members can link their forum account with their GhostNode account (*Account management → GhostNode account*). The flow is OAuth 2.0 authorization code with PKCE and state (WoltLab's `AbstractOauth2Action`) against the website's own app system with the narrow scope **`presence`**:

- The forum gets only what the person released on the website (*My area → Public profile*): display name, online yes/no (VRChat running, reported by the VRC Nexus desktop app – never world or instance), VRChat name and/or VRChat profile link, address of the public profile page. Never passwords, e-mail addresses or 🔞 ***.
- The forum stores only the revocable access token, encrypted with `SIGNATURE_SECRET` (AES-256-GCM), plus a small cache of those fields (`wcf1_vrcnexus_link`). One GhostNode account can be linked to one forum account.
- *Remove link* deletes the row and revokes the token on the website. The person can also disconnect the forum on the website (*My area → Privacy → Connected apps*); the cronjob then marks the link as invalid.
- Cronjob (every 5 minutes): refreshes all links with one request per 100 links (`api.php?r=presence/batch`).
- Box **"In VRChat right now"** (ACP → Appearance → Boxes, system box, sidebar by default): linked members who released their online status and are in VRChat.

Setup: on the GhostNode website open *Developer portal → OAuth apps*, create a **confidential** app and enter the forum's callback address as redirect address – `https://<forum>/index.php?vrc-nexus-link/` (or `https://<forum>/vrc-nexus-link/` with URL rewriting; it must match exactly). Then enter website address, client ID (`gnc_…`) and client secret (`gns_…`) in ACP → Configuration → Options → Users → *GhostNode link*.

Tests (mocks only, no WoltLab installation): `php apps/woltlab-plugin/tests/link_test.php`; with `GHOSTNODE_WEB=<checkout of the website>` additionally end-to-end against a throw-away copy of the website. The XML files validate against the WoltLab 6.0 XSDs (`xmllint --schema`).

## Login with GhostNode (1.2.0)

Button **"Mit GhostNode anmelden"** on the login page and the registration page (template events `login` → `3rdpartyButtons`, `register` → `sections`). Off by default.

Setup: in the app you already use for the link (*Developer portal → OAuth apps*, confidential), add the forum's second redirect address `https://<forum>/index.php?vrc-nexus-auth/` (or `https://<forum>/vrc-nexus-auth/` with URL rewriting – must match exactly). Then switch on ACP → Configuration → Options → Users → *GhostNode link* → **Offer "Log in with GhostNode"**. Website address, client ID and secret are the ones of the link. The website address must be exactly the website's issuer (`https://…`, no trailing slash), otherwise every login is refused.

How it works:

- OAuth 2.0 authorization code + PKCE + state (WoltLab's `AbstractOauth2Action`) plus an OpenID Connect nonce. Scopes: `openid profile presence` – never `email`, never 🔞 ***.
- The id_token is checked in the forum: RS256 signature with the website's key (`oauth.php?r=jwks`, TLS verification on), `iss` = website address, `aud` = client ID, `exp`/`iat` (60 s leeway), `nonce` (single use, bound to the browser session, 10 minutes), `sub`. `alg` other than RS256, unknown keys or keys named inside the token are refused. State, PKCE verifier and nonce are removed after one use.
- Which forum account: the link table (`wcf1_vrcnexus_link`, made from inside the forum account) or `authData = ghostnode:<id>` (account registered with GhostNode). **Existing forum accounts are never matched by e-mail address or username.** To use GhostNode login with an existing account, log in normally and link it under *Account management → GhostNode account*.
- Bound account → logged in (banned accounts are refused; accounts with multi-factor authentication must enter their second factor first). An existing link gets the new token (old one revoked).
- Not bound → WoltLab's registration form with the GhostNode name as suggested username and no password (like WoltLab's GitHub login); the e-mail address must be entered and confirmed as usual. After registering, the account is bound (`authData`) and linked. Registration closed → a clear message. Registration data in the session expires after 30 minutes; the token is kept there only encrypted.
- Logged in → links the account (same as the 1.1 link). A GhostNode account that belongs to another forum account is refused.
- Failed logins are written to WoltLab's authentication-failure log (reason code only, never tokens); 10 failures from one IP within 30 minutes block GhostNode login for that IP for the rest of that time. Tokens never appear in URLs or logs; tokens that are not stored are revoked on the website right away.
- Why linking from inside the account does not set `authData`: WoltLab's account management skips the current-password check for every account with `authData`, and `authData` holds only one provider (it would replace a GitHub/Google login). Accounts registered with GhostNode have no password (WoltLab's rule for third-party accounts) – removing the GhostNode *link* there keeps GhostNode login (`authData`); "Forgot password" sends them to GhostNode login (alias action `GhostnodeAuth`, the controller name WoltLab derives from `authData`). Disconnecting the GhostNode login itself in *Account management* is not supported (the checkbox WoltLab shows there has no effect; the text says so).

Tests: `php apps/woltlab-plugin/tests/login_test.php` (mocks only; with `GHOSTNODE_WEB=<checkout of the website>` additionally checks an id_token issued by a throw-away copy of the website).

Unsure (needs a real WoltLab 6 test installation): the RegisterForm events `registerVia3rdParty`/`saved` and the template events were checked in WoltLab's 6.0 source but not run inside WoltLab; behaviour of the session change during registration.

## Build & install

```bash
./build.sh          # creates com.ghostnode.vrcnexus.tar
```

ACP → Packages → *Upload package* → `com.ghostnode.vrcnexus.tar`. Test on a separate test installation first.
