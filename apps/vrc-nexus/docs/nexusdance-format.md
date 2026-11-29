# `*.nexusdance.json` – exchange format, version 1

Written by VRC Nexus 9.5.2 (`backend/dancebake.js`, dance studio card "Export für Unity / MMD-Station"),
read by the GhostNode Unity tool (`apps/unity-tools/Dance`). Own format of GhostNode Labs.
The file is plain UTF-8 JSON without spaces. MMD4Mecanim is never used anywhere in this chain.

## Conventions

| Topic | Rule |
|---|---|
| Axes | Unity, left-handed: +X right, +Y up, +Z forward. The dancer faces **+Z**; the character's left side is −X. MMD data is converted with a 180° turn about Y (position `(x, y, z) → (−x, y, −z)`, quaternion `(x, y, z, w) → (−x, y, −z, w)`). |
| Quaternions | `[x, y, z, w]`, normalised. Each track is sign-continuous (no `q` → `−q` flips between frames). |
| Time | `fps` = 30. Every per-frame array has exactly `frames` entries; frame `i` is at `i / 30` s. `duration` = `(frames − 1) / 30`. |
| Length | `frames` = the longest of motion, camera and prop; shorter tracks hold their last value. Max. 30 minutes. |
| Units | Motion is normalised to body height 1.0 (MMD model height 20 units = 1.0). Camera and prop use metres: MMD unit × 0.08 (a 20-unit model ≈ 1.60 m). |
| Rounding | Numbers have at most 5 decimals, morph values 4. No `-0`. |
| Size | Max. 50 MB (the app refuses larger exports; above 20 MB it warns). A 3:20 min dance with camera and prop ≈ 10 MB. |

## Top level

```json
{ "format": "nexusdance", "version": 1, "app": "VRC Nexus 9.5.2", "fps": 30, "frames": 5984, "duration": 199.43333,
  "source":   { "motion": "motion.vmd", "model": "<model name in the VMD>", "camera": "camera.vmd" | null, "prop": "chair.vmd" | null, "music": "song.mp3" | null },
  "credits":  { "motion": "", "camera": "", "music": "", "stage": "", "note": "" },
  "skeleton": { ... }, "motion": { ... }, "morphs": { ... },
  "camera":   null | { ... }, "prop": null | { ... },
  "options":  { "write_defaults": true, "drop_eye_jaw": true, "no_gesture_control": true, "morph_lang": "jp" },
  "warnings": [ "text", ... ] }
```

Readers must ignore unknown fields. Optional fields (marked *optional*) may be missing in other writers' files.

- `source.music` *optional* – file name of the music the user picked (the music itself is never in the file).
- `credits` – free text the user entered (motion, camera, music, stage authors, note). Exporters should put them into `credits.txt`.
- `options` – user choices for the Unity side: `write_defaults` (Write Defaults of the generated states), `drop_eye_jaw`
  (remove eye/jaw muscle curves – the app already leaves out `LeftEye`/`RightEye`), `no_gesture_control` (no Gesture-layer
  control in the states), `morph_lang` *optional* (`jp` | `en` | `vrc`, language used for morph targets).
- `warnings` *optional* – German hints from the converter (missing bones, clamped morphs, duplicates …).

## `skeleton`

```json
{ "height": 1.0, "height_m": 1.6, "eye_height_m": 1.464, "rest_pose": "mmd-a-pose", "arm_down_deg": 37, "units_per_height": 20,
  "bones": [ { "name": "Hips", "parent": null, "rest": [0, 0.53, 0] }, { "name": "Spine", "parent": "Hips", "rest": [0, 0.53, 0] }, ... ] }
```

- `bones` – Unity `HumanBodyBones` names, parents always listed before children. `rest` = world position of the bone in the
  rest pose (normalised height, Unity axes, floor at y = 0).
- The rest pose is the **MMD standard pose (A-pose, arms 37° below horizontal, hands flat, fingers straight along the hand)**.
  In this pose every bone's world rotation is identity, so every `rot` value of the rest pose is `[0, 0, 0, 1]`.
- `height_m` *optional* (default 1.6) – size of the reference figure; `eye_height_m` *optional* (default 0.93 × `height_m`) –
  eye height of the reference figure (the app writes 0.915 × 1.6 = 1.464 from its own skeleton), used by the station to set the eye height.
- `rest_pose`, `arm_down_deg`, `units_per_height` *optional* – informative.

### Bone mapping (MMD → HumanBodyBones)

| HumanBodyBones | MMD bone | Note |
|---|---|---|
| Hips | 下半身 | world rotation includes 全ての親/センター/グルーブ/腰 |
| Spine | 上半身 | |
| Chest | 上半身2 | `UpperChest` is never written (stays at rest) |
| Neck / Head | 首 / 頭 | |
| Left/RightShoulder | 左肩 / 右肩 | includes 肩P |
| Left/RightUpperArm | 腕 | 肩C cancels 肩P as in MMD |
| Left/RightLowerArm | ひじ | **includes arm twist 腕捩** |
| Left/RightHand | 手首 | **includes wrist twist 手捩** |
| Left/RightUpperLeg, LowerLeg, Foot, Toes | 足, ひざ, 足首, つま先 | **leg IK (足ＩＫ/つま先ＩＫ) baked** |
| Thumb Proximal/Intermediate/Distal | 親指０/１/２ | files without 親指０: 親指１/２ → Proximal/Intermediate, Distal at rest |
| Index/Middle/Ring/Little Proximal…Distal | 人指/中指/薬指/小指 １/２/３ | |
| Left/RightEye | 左目/右目 (+ 両目 on both) | only when `drop_eye_jaw` is false |

IK bones, 操作中心, hair, skirt, D-bones and helper twist bones (腕捩1–3 …) are not exported. Leg IK uses the app's own solver
(same code as the live tracker mode, `backend/dance.js`); the IK on/off switches of the VMD are honoured per frame.

## `motion`

```json
{ "hips_pos": [[x, y, z], ...], "rot": { "Hips": [[x, y, z, w], ...], "Spine": [...], ... } }
```

- `hips_pos` – **absolute** position of the Hips bone per frame, normalised to height 1.0, floor at y = 0, Unity axes
  (rest: `[0, 0.53, 0]`). Multiply by the avatar's scale (e.g. avatar hips height / `skeleton.bones.Hips.rest[1]`).
- `rot[bone]` – **local rotation relative to the humanoid parent** (from the `parent` field), in frames aligned with the
  world axes at rest: `world(bone) = world(parent) × rot[bone]`, `world(Hips) = rot.Hips`. `world(bone)` is the rotation
  *from the rest pose* (a world-space delta).
- Applying it to an avatar (what the Unity tool does): bring each avatar limb into the file's rest direction
  (`FromToRotation(avatarChild − avatarBone, restChild − restBone)`, i.e. A-pose arms), remember that rest world rotation
  `R0`, then per frame `avatarWorld = world(bone) × correction × R0` and record with `HumanPoseHandler`.

## `morphs`

```json
{ "あ": { "target": "あ", "values": [0, 0.25, ...] }, "まばたき": { "target": "まばたき", "values": [...] } }
```

- Key = morph name in the VMD; `target` = blendshape name on the avatar (empty → not written). `values` 0…1 per frame
  (clamped – some motions use values above 1; MMD clamps them too). Unity curves use × 100.
- Only morphs that are non-zero somewhere and have a target are written.
- Mapping table: `backend/data/mmd-morphs.json` (own table: expressions with JP, EN and VRChat names). The user can override
  every target in the app. **One track per expression:** if a motion contains the same expression in several languages
  (e.g. `あ` and `a`) only one is kept and the app warns; two tracks pointing to the same target are also reduced to one.
  If the user pastes the blendshape list of the face mesh, the app warns when the mesh has an expression in several
  languages (the "face 3×" problem) and picks the chosen language.

## `camera`

```json
{ "target_pos": [[x, y, z], ...], "target_rot": [[x, y, z, w], ...], "distance": [-3.6, ...], "fov": [30, ...] }
```

Three-level rig as in MMD: **Target** (`target_pos`, `target_rot`, metres, Unity axes) → **Distance** (local position
`(0, 0, −distance)`, local rotation 180° about Y) → **Camera** (vertical `fov` in degrees).
`distance` keeps the **MMD sign**: negative = camera in front of the target (default MMD camera −45 units = −3.6 m).
Equivalent world values: `cameraPos = target_pos + target_rot × (0, 0, −distance)`, `cameraRot = target_rot × Euler(0, 180, 0)`.
Positions use × 0.08 m; for an avatar of height *h* scale them by *h* / 1.6 if the dance should be framed the same way.
MMD camera Euler angles are converted with yaw-pitch-roll order and their sign checked on real files (camera stays above
the floor); orthographic cameras are not supported.

## `prop`

```json
{ "name": "折りたたみ椅子", "bones": ["全ての親", "センター"], "pos": [[x, y, z], ...], "rot": [[x, y, z, w], ...] }
```

Track of the prop's root (全ての親 combined with センター; otherwise the bone with the most keys), metres (× 0.08), Unity axes,
relative to the stage origin. `bones` *optional* – which VMD bones were used.

## Photo-studio camera path (app only)

The same camera VMD can also be saved as a 9.3 photo-studio path (`ps_paths`, format of `renderer/js/nexus-photocore.js`:
`{ name, ease: "linear", rate: 30, loop: false, keys: [{ t, pose: [x, y, z, rx, ry, rz], zoom }] }`). Pose = world position
of the dancer (origin + yaw entered by the user) + camera path scaled by body height / 20, rotation as Unity Euler degrees
(as `/usercamera/Pose`), zoom = MMD field of view clamped to 20–150. The photo studio allows 60 points per path: the app
keeps the points with the largest error first; with "split" it writes several paths of ≤ 60 points ("Name 1", "Name 2" …,
each starting at 0 s with its `offset` in the response).

## Licences

Motion, camera, music and stage data belong to their authors – many forbid redistribution or certain uses. The app shows this
hint next to the export button and stores the credits in the file.
