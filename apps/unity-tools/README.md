# VRC Nexus – Unity tools

Small, dependency-free helpers for creators who want their avatars or worlds to work with VRC Nexus.
Own implementation; only Unity and the official VRChat SDK are required.

| Folder | Project type | What it does |
| --- | --- | --- |
| `Editor/` | Avatar project (VRChat SDK 3 – Avatars) | **Tools ▸ VRC Nexus ▸ Avatar-Setup** window, **Tools ▸ VRC Nexus ▸ Avatar-Tanz einrichten** (dance clips in the Action layer) |
| `World/` | World project (VRChat SDK 3 – Worlds + UdonSharp) | `NexusToyBridge` behaviour for world triggers |
| `World/` + `World/Editor/` | World project (Unity 2022.3.22f1, VRChat Worlds SDK via VCC, TextMeshPro) | **GhostNode VIP board** (`NexusVipBoard` + **Tools ▸ GhostNode ▸ VIP-Tafel erstellen**), shipped as `GhostNode-VIP-Board.unitypackage` |
| `Dance/` + `Dance/Editor/` | Avatar or world project (Unity 2022.3; station: VRChat Worlds SDK + UdonSharp, TextMeshPro) | **Tools ▸ VRC Nexus ▸ Tanz-Import** (dance import from VRC Nexus) and the `NexusDanceStation` world station – in `GhostNode-VIP-Board.unitypackage` under `Assets/GhostNode/Dance/` |
| `Tools/Editor/` | Avatar- **oder** Welt-Projekt (Unity 2022.3) | **Tools ▸ GhostNode ▸ Nexus-Werkzeuge** (2.0): Prüfliste, Avatar-Parameter mit Budget-Check, Welt-Bausteine per Klick – in `GhostNode-VIP-Board.unitypackage` enthalten |

## Installation

Copy the folder you need into your Unity project's `Assets/` (for example `Assets/VRC Nexus/Editor`).
Each script is wrapped in compile guards, so copying the wrong folder into a project does not break compilation –
it simply does nothing there.

## Nexus tools window (`Tools/Editor/NexusToolsWindow.cs`)

**Tools ▸ GhostNode ▸ Nexus-Werkzeuge** (UI in German; details in `Tools/NexusTools-README.md`, shipped in the package as
`Assets/GhostNode/NexusTools/README.md`). Three tabs: a checklist (SDK, Unity version, parameter budget, duplicate names),
Avatar (adds the heart-rate parameters VRC Nexus really sends – `HR`, `HRPercent`, `isHRActive`, `isHRConnected`,
`onesHR/tensHR/hundredsHR` – local or synced, with budget check, Undo and an optional expressions submenu) and World
(inserts the VIP board and a text-only "Nexus Info" sign in front of the Scene view camera). It never adds adult-area
parameters or objects. SDK-specific code sits behind compile guards, so the file compiles in any project.

## Avatar-Setup window (`Editor/NexusAvatarTool.cs`)

Select an avatar with a *VRC Avatar Descriptor* in the scene, then open **Tools ▸ VRC Nexus ▸ Avatar-Setup**.

- **Check** – synced parameter budget (bits used of 256), detected VRCFury plug/socket components, OGB/OscGB
  components and PCS parameters (detected by name only, no dependency on those packages), existing `NX/*`
  parameters, FX layers, and warnings (missing FX controller, mixed Write Defaults, `NX/*` only in the FX controller).
- **Create parameters** – adds the parameters VRC Nexus reads and writes, with Undo:

  | Parameter | Type | Meaning |
  | --- | --- | --- |
  | `NX/Toy` | Float | current device intensity 0–1, sent by VRC Nexus |
  | `NX/Lust` | Float | a 0–1 value for your own effects (see the in-app help) |
  | `NX/Consent` | Int | traffic light: 0 green, 1 yellow, 2 red |

  Each parameter can be local (costs no budget – VRC Nexus sets it via OSC) or synced (others see the effect,
  recommended for `NX/Consent`). Optionally the parameters are also added to the FX controller.
- **Consent layer** (optional) – creates an FX layer `NX Consent` with three states that switch your own
  green/yellow/red indicator objects (Write Defaults off, clips saved next to the controller).

Nothing is uploaded or sent anywhere; the window only edits your local assets.

## Avatar dance (`Editor/NexusAvatarDance.cs`)

**Tools ▸ VRC Nexus ▸ Avatar-Tanz einrichten** puts one or more humanoid dance clips you already have into your avatar's
**Action** playable layer, so the whole body – including head and hands – follows the dance in VR and on desktop
(OSC trackers alone cannot move head and hands).

- Adds a layer `NexusDance` to the Action controller (a new controller is created if the descriptor still uses the
  default one; an existing controller keeps its other layers, and re-running replaces only this layer).
- One state per clip (`Tanz 1` … `Tanz n`). Entering a dance: VRChat tracking control → *Animation* for head, hands,
  fingers, hip and feet (eyes and mouth unchanged, so blinking and visemes keep working) and the Action layer is blended in.
  Leaving it – parameter changed, **stop (0)**, or the clip has ended – goes through `Ende n`, which sets everything back
  to *Tracking* and blends the Action layer out. The idle state `Warten` also returns tracking after loading.
- Parameter (exact name): **`NexusDance`** – Int, 0 = stop, 1..n = dance n; network-synced (8 bits, so others see the
  dance), not saved, default 0. The tool refuses to add it when the 256-bit budget would be exceeded.
- Optional Expressions submenu **Tanz** with one toggle per dance (max. 8; more dances can still be started via OSC).
- VRC Nexus starts a dance in time with the music by sending `/avatar/parameters/NexusDance` over OSC and sets it back to 0
  at the end or on stop.
- Write Defaults on/off and blend times are selectable; everything uses Undo. No Gesture-layer control is added.
- **Output "Als VRCFury-Prefab" (recommended, does not change the avatar):** when VRCFury is installed, the tool creates
  a child object `NexusDance (VRCFury)` (also saved as a prefab under `Assets/GhostNode/Dance/Generated/`) with a VRCFury
  *Full Controller* that merges our own Action controller, a parameters asset containing only `NexusDance` (kept global,
  so the name stays the same for OSC) and the *Tanz* menu at build time. VRCFury is **not bundled and not a dependency**:
  it is detected at editor time by reflection through its public API (`com.vrcfury.api.FuryComponents.CreateFullController`);
  no VRCFury code is copied. Without VRCFury the window shows "VRCFury über die VCC installieren" and offers the direct mode.
- **Direct mode (fallback):** edits the avatar's Action controller, Expression Parameters and menu; before that it copies
  each of them to `<name>.backup-<date-time>` next to the original.
- VRCFury licence (read 2026-11-29, VRCFury `LICENSE.md`, (c) Senky): own licence, not open source – free personal use;
  commercial use allowed if users download VRCFury themselves from the official channel (vcc.vrcfury.com), it is not
  redistributed with your product and not modified. We only reference its components and never ship it.

## Dance import (`Dance/Editor/`)

**Tools ▸ VRC Nexus ▸ Tanz-Import** reads a `*.nexusdance.json` written by the VRC Nexus dance studio (exchange format
`nexusdance` version 1: 30 fps, per-frame local bone rotations relative to rest in Unity axes, hips position normalised to
body height 1, morph tracks, optional camera and prop). Own JSON reader, no external libraries. **MMD4Mecanim is not used
and not needed.** German creator guide: [`docs/unity-tanz-import.md`](../../docs/unity-tanz-import.md) (shipped as
`Assets/GhostNode/Dance/ANLEITUNG.md`).

- **Humanoid clip for any avatar:** the pose is rebuilt frame by frame on the chosen avatar (rest pose from the avatar's
  own setup; limb directions are aligned to the file's rest pose, so A-pose vs. T-pose does not matter) and recorded with
  `HumanPoseHandler.GetHumanPose` into muscle curves (`RootT`/`RootQ` + `HumanTrait.MuscleName`). The original pose is
  restored afterwards. Hips movement is scaled by *avatar hips height ÷ file hips height* (fallback: head height).
  Clip settings: Bake Into Pose (rotation, Y, XZ, based upon Original), loop off. Eye/jaw muscle curves can be dropped.
- **Face:** morph tracks → `blendShape.*` curves on a chosen SkinnedMeshRenderer (0–1 → 0–100, clamped, one track per
  blendshape, duplicates reported).
- **Camera:** generic clip for a 3-level rig (`Target` → `Distance`, rotated 180° on Y with local z = −distance → `Camera`
  with field of view) plus a *create camera rig* button (renders into a RenderTexture so it never takes over the screen).
- **Prop:** generic transform clip for an object `Prop` below an Animator.
- **Export profile "MMD-Station (Welt)":** per position `Motion_<n>.anim`, `Station_<n>.controller` (state `Motion`,
  tracking → Animation on enter, then `Ende` → tracking back), `NPC_<n>.controller`; `Camera.anim` + `Camera.controller`
  (state `Camera Motion`), `Prop.anim` + `Prop.controller`, `TrackingReset.controller`, `credits.txt`. Write Defaults
  on/off, no Gesture-layer control. Re-exporting keeps asset GUIDs, so references stay intact.
- **Export "Avatar-Tanz (Action-Ebene)":** the recorded clips (file 1 = dance 1, further files = dance 2..n) are handed to
  *Avatar-Tanz einrichten* (see above, parameter `NexusDance`).

## Dance station (`Dance/NexusDanceStation.cs`, `Dance/NexusDanceSeat.cs`)

A slim UdonSharp station of our own. One `NexusDanceSeat` per position sits on the object with the `VRCStation`.
Players sign up by clicking a seat; whoever presses **Start** (`DanceStart`) sets a synced start time
(`Networking.GetServerTimeInMilliseconds()` + 3 s pre-roll). Every client starts the music and the world animators
(camera, prop, NPC previews) at the same song time; late joiners and lagging clients jump to the elapsed time
(catch-up tolerance 0.5 s). Signed-up players get their avatar eye height set to the dance's norm height
(`SetAvatarEyeHeightByMeters`) and are seated at the start time; the remembered height is restored afterwards.
Tracking is returned at the end of the clip (controller state `Ende`), on station exit (via a reset station) and with the
**Steuerung zurück** button (`ReturnControl`). Also `DanceStop` and `ToggleNpc` (NPC preview on empty positions).

**Honest limits:** every client plays the motion on its own PC; the world only distributes the start time, so ping and
PC load cause offsets. An avatar's dance starts on each client when that client sees the player sit down – people who
join the instance mid-dance see dancers offset (music, camera and NPCs do jump to the right time).

**Credits/licences:** motions, cameras, music and stages belong to their authors – respect their terms (many forbid
redistribution or certain uses) and credit them in the world (`credits.txt` is exported for that).

## World bridge (`World/NexusToyBridge.cs`)

An UdonSharp behaviour that writes one line into the VRChat log for the **local** player only:

```
[NexusToy] pulse <intensity 0–1> <seconds>
[NexusToy] set <intensity 0–1> [seconds]
[NexusToy] stop
```

Put it on an object with a trigger collider (enter → pulse, exit → stop) or call `Pulse()`, `Hold()`, `Stop()` or
`PulseWith(level, seconds)` from your own Udon scripts.

VRC Nexus only reacts when the player has enabled the world bridge themselves, caps the intensity with their own
maximum, ignores old log lines, and always honours the consent light and the panic button. Players without VRC Nexus
are not affected at all.

## VIP board (`World/NexusVipBoard.cs`, `World/Editor/NexusVipBoardBuilder.cs`)

A neon name board for VRChat worlds: loads a list of VIPs / Ko-fi supporters with VRChat String Loading
(primary URL: GitHub Gist raw – a trusted domain; fallback: the GhostNode website `vip.php?l=<list>`), shows the names
on any number of TextMeshPro/UI Text fields with automatic paging, separate area for Ko-fi, loading/error state,
sends `OnLocalPlayerIsVip` to your own scripts and can pass the names to another UdonBehaviour – for example the
"VIP" role of ValenVRC's Security Keypad. Full guide (requirements, URLs, VRChat limits, keypad setup, security notes):
[`World/VipBoard-README.md`](World/VipBoard-README.md) – the same file is included in the package as `README.md`.

**Requirements:** Unity 2022.3.22f1, VRChat Worlds SDK from the Creator Companion (UdonSharp included), TextMeshPro.

**Package:** `GhostNode-VIP-Board.unitypackage` is attached to every VRC Nexus release (CI job `unity-package` in
`.github/workflows/vrc-nexus-app.yml`). Build it locally without Unity:

```bash
node apps/unity-tools/tools/pack-unitypackage.js          # → apps/unity-tools/dist/GhostNode-VIP-Board.unitypackage
node apps/unity-tools/tools/test-unitypackage.js apps/unity-tools/dist/GhostNode-VIP-Board.unitypackage
```

It imports into `Assets/GhostNode/VipBoard/` (fixed GUIDs, so re-importing updates the files). The prefab is not
shipped as YAML; **Tools ▸ GhostNode ▸ VIP-Tafel erstellen** generates it in your project
(`Assets/GhostNode/VipBoard/VipBoard.prefab`) and **Tools ▸ GhostNode ▸ VIP-Tafel in Szene einfügen** places it.

**List format:** `GROUP|Display name` per line, `#` comments, empty lines ignored, case and surrounding spaces do not
matter. Players are matched by display name (Udon has no user IDs; display names can change). Everything runs locally
on each client – access control is only as strong as the system it feeds.

