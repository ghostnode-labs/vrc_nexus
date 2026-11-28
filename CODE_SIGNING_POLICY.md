# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## What is signed

Only the Windows release files of **VRC Nexus** that are built from this public repository by GitHub Actions
(`.github/workflows/vrc-nexus-app.yml`):

- `VRC-Nexus-<version>-Setup.exe` (installer)
- `VRC-Nexus-<version>-portable.exe` (portable build)

Nothing is signed that was built outside of GitHub Actions or that contains code not published in this repository.
Third-party components (Electron, Node.js modules, OpenVR) are used as published by their maintainers.

## Team roles

| Role | Who | What |
|---|---|---|
| Committer / reviewer | the repository owner (GhostNode) | writes and reviews every change that goes into a release |
| Approver | the repository owner (GhostNode) | approves each signing request in SignPath before a release is signed |

All team members use multi-factor authentication for GitHub and SignPath.

## Build and release process

1. Every change is committed to this repository; tests run on every push (`npm test`, mocked accounts only).
2. GitHub Actions builds the Windows files from the checked-in source and uploads them as a build artifact.
3. The artifact is submitted to SignPath; the approver checks the request (version, commit, workflow run) and approves it.
4. The signed files are verified (`Get-AuthenticodeSignature`) and attached to the GitHub release `vrc-nexus-v<version>`.

## Privacy

VRC Nexus does not send personal data anywhere without the user's action. Account data for VRChat stays on the user's
device (the VRChat password is never stored). Optional online features (GhostNode account, community, cloud backup,
HypeRate relay) are described in the README and only work after the user turns them on. See the README for details.
