# VRC Nexus – VRChat for WoltLab Suite

Package `com.ghostnode.vrcnexus` for **WoltLab Suite Core 6.x** (free, no paid apps needed).

| BBCode | Example |
|---|---|
| `[vrcworld]` | `[vrcworld]wrld_…[/vrcworld]` or `[vrcworld]https://vrchat.com/home/world/wrld_…[/vrcworld]` |
| `[vrcavatar]` | `[vrcavatar]avtr_…[/vrcavatar]` |
| `[vrcgroup]` | `[vrcgroup]grp_…[/vrcgroup]` |

Renders an info card with link to vrchat.com. Works in every editor of the Core (articles, comments, profiles) and in apps such as the forum.

**Optional details** (name, author, image, capacity, visits …): ACP → Configuration → Options → Messages → *VRC Nexus* → *Info source*. Enter an HTTPS address that returns JSON for `?kind=world|avatar|group&id=…`:

```json
{ "name": "…", "author": "…", "image": "https://…", "description": "…", "capacity": 32, "visits": 1234, "favorites": 56, "members": 0 }
```

Answers are cached (default 60 minutes) in `cache/vrcnexus_*.json`. Without an info source the cards show ID and link only – no requests to VRChat are made by the forum.

### New in 1.2.0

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

## Build & install

```bash
./build.sh          # creates com.ghostnode.vrcnexus.tar
```

ACP → Packages → *Upload package* → `com.ghostnode.vrcnexus.tar`. Test on a separate test installation first.
