// GhostNode – Tanz-Import: baut aus einer NxDance die Unity-Clips. Eigene Umsetzung.
//  - Humanoid-Clip: Pose Bild für Bild auf den Ziel-Avatar setzen und mit HumanPoseHandler.GetHumanPose als Muskel-Kurven
//    aufnehmen (RootT/RootQ + HumanTrait.MuscleName). Danach wird die Original-Pose wiederhergestellt.
//  - Morphs → Blendshape-Kurven, Kamera → 3-Ebenen-Rig (Ziel → „Distance“ → Kamera), Requisite → Transform-Kurven.
// Studiert (nur Konzept, kein Code übernommen): ShiinaRinne/MMD6UnityTool – Aufbau Ziel → Distance (180° um Y) → Kamera
// und Morph-Gewicht 0–1 → 0–100. MMD4Mecanim wird nicht benutzt und nicht gebraucht.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

namespace GhostNode.Dance.EditorTools
{
    public static class NxClips
    {
        public const string CamTarget = "Target", CamDistance = "Target/Distance", CamCamera = "Target/Distance/Camera", PropPath = "Prop";

        // Knochen, deren Richtung (zum Kind) an die Ruhepose der Datei angeglichen wird (A-/T-Pose-Unterschied).
        // Rumpf, Hals und Kopf werden nicht angeglichen (bleiben wie im Avatar).
        static readonly HumanBodyBones[,] DirChild =
        {
            { HumanBodyBones.LeftShoulder, HumanBodyBones.LeftUpperArm }, { HumanBodyBones.RightShoulder, HumanBodyBones.RightUpperArm },
            { HumanBodyBones.LeftUpperArm, HumanBodyBones.LeftLowerArm }, { HumanBodyBones.RightUpperArm, HumanBodyBones.RightLowerArm },
            { HumanBodyBones.LeftLowerArm, HumanBodyBones.LeftHand }, { HumanBodyBones.RightLowerArm, HumanBodyBones.RightHand },
            { HumanBodyBones.LeftHand, HumanBodyBones.LeftMiddleProximal }, { HumanBodyBones.RightHand, HumanBodyBones.RightMiddleProximal },
            { HumanBodyBones.LeftUpperLeg, HumanBodyBones.LeftLowerLeg }, { HumanBodyBones.RightUpperLeg, HumanBodyBones.RightLowerLeg },
            { HumanBodyBones.LeftLowerLeg, HumanBodyBones.LeftFoot }, { HumanBodyBones.RightLowerLeg, HumanBodyBones.RightFoot },
            { HumanBodyBones.LeftFoot, HumanBodyBones.LeftToes }, { HumanBodyBones.RightFoot, HumanBodyBones.RightToes },
            { HumanBodyBones.LeftThumbProximal, HumanBodyBones.LeftThumbIntermediate }, { HumanBodyBones.LeftThumbIntermediate, HumanBodyBones.LeftThumbDistal },
            { HumanBodyBones.LeftIndexProximal, HumanBodyBones.LeftIndexIntermediate }, { HumanBodyBones.LeftIndexIntermediate, HumanBodyBones.LeftIndexDistal },
            { HumanBodyBones.LeftMiddleProximal, HumanBodyBones.LeftMiddleIntermediate }, { HumanBodyBones.LeftMiddleIntermediate, HumanBodyBones.LeftMiddleDistal },
            { HumanBodyBones.LeftRingProximal, HumanBodyBones.LeftRingIntermediate }, { HumanBodyBones.LeftRingIntermediate, HumanBodyBones.LeftRingDistal },
            { HumanBodyBones.LeftLittleProximal, HumanBodyBones.LeftLittleIntermediate }, { HumanBodyBones.LeftLittleIntermediate, HumanBodyBones.LeftLittleDistal },
            { HumanBodyBones.RightThumbProximal, HumanBodyBones.RightThumbIntermediate }, { HumanBodyBones.RightThumbIntermediate, HumanBodyBones.RightThumbDistal },
            { HumanBodyBones.RightIndexProximal, HumanBodyBones.RightIndexIntermediate }, { HumanBodyBones.RightIndexIntermediate, HumanBodyBones.RightIndexDistal },
            { HumanBodyBones.RightMiddleProximal, HumanBodyBones.RightMiddleIntermediate }, { HumanBodyBones.RightMiddleIntermediate, HumanBodyBones.RightMiddleDistal },
            { HumanBodyBones.RightRingProximal, HumanBodyBones.RightRingIntermediate }, { HumanBodyBones.RightRingIntermediate, HumanBodyBones.RightRingDistal },
            { HumanBodyBones.RightLittleProximal, HumanBodyBones.RightLittleIntermediate }, { HumanBodyBones.RightLittleIntermediate, HumanBodyBones.RightLittleDistal },
        };

        public sealed class Options
        {
            public bool useAvatarRestPose = true;   // Grundpose aus der Avatar-Einstellung (humanDescription.skeleton) nehmen
            public bool dropEyeJaw = true;          // Augen-/Kiefer-Muskeln weglassen
            public SkinnedMeshRenderer face;        // Ziel-Mesh für Morphs (null = keine Gesichts-Kurven)
            public bool faceCurves = true;
        }

        /// <summary>Prüft, ob der Animator ein gültiger Humanoid-Avatar ist; sonst Fehlertext.</summary>
        public static string CheckAvatar(Animator a)
        {
            if (a == null) return "Kein Avatar gewählt.";
            if (a.avatar == null || !a.avatar.isValid || !a.avatar.isHuman) return "Der Animator hat keinen gültigen Humanoid-Avatar (Rig → Animation Type: Humanoid).";
            if (a.GetBoneTransform(HumanBodyBones.Hips) == null) return "Avatar ohne Hüfte (Hips).";
            return null;
        }

        /// <summary>Ungefähre Augenhöhe des Avatars in Metern (Kopf-Knochen × 1,06 – nur Anzeige/Schätzung).</summary>
        public static float EstimateEyeHeight(Animator a)
        {
            var head = a != null ? a.GetBoneTransform(HumanBodyBones.Head) : null;
            return head != null ? (head.position.y - a.transform.position.y) * 1.06f : 0f;
        }

        // ------------------------------------------------------------------------------------------------ Humanoid
        /// <summary>
        /// Nimmt den Tanz als Humanoid-Clip auf. Die Datei liefert je Knochen die lokale Drehung relativ zur Ruhepose
        /// (Unity-Achsen, Ruhe-Achsen = Welt-Achsen wie in MMD). Daraus: Welt-Delta W = W(Eltern) × q, auf den Avatar-Knochen
        /// als Drehung = Wurzel × W × C × R (R = Ruhe-Drehung des Avatar-Knochens, C = Angleichung der Knochen-Richtung an die
        /// Ruhepose der Datei, z. B. A-Pose → T-Pose). Hüft-Position: Datei-Wert (normiert auf Höhe 1) × Maßstab; Maßstab =
        /// Hüfthöhe des Avatars / Hüfthöhe der Datei-Ruhepose (Bein-Länge passt dadurch; Rückfall: Kopf-Höhe).
        /// </summary>
        public static AnimationClip BakeHumanoid(NxDance d, Animator anim, Options opt, List<string> log)
        {
            string err = CheckAvatar(anim);
            if (err != null) throw new InvalidOperationException(err);
            Transform root = anim.transform;
            var all = root.GetComponentsInChildren<Transform>(true);
            var snapPos = new Vector3[all.Length];
            var snapRot = new Quaternion[all.Length];
            var snapScl = new Vector3[all.Length];
            for (int i = 0; i < all.Length; i++) { snapPos[i] = all[i].localPosition; snapRot[i] = all[i].localRotation; snapScl[i] = all[i].localScale; }
            bool animWasEnabled = anim.enabled;
            HumanPoseHandler handler = null;
            try
            {
                anim.enabled = false; // nichts darf die Pose während der Aufnahme überschreiben
                if (opt.useAvatarRestPose) ApplySkeletonRest(anim, all);
                return Record(d, anim, opt, log, out handler);
            }
            finally
            {
                EditorUtility.ClearProgressBar();
                if (handler != null) handler.Dispose();
                for (int i = 0; i < all.Length; i++)
                {
                    if (all[i] == null) continue;
                    all[i].localPosition = snapPos[i]; all[i].localRotation = snapRot[i]; all[i].localScale = snapScl[i];
                }
                anim.enabled = animWasEnabled;
            }
        }

        /// <summary>Setzt die Knochen auf die Pose aus der Avatar-Einstellung (meist T-Pose). Die Wurzel bleibt unberührt.</summary>
        static void ApplySkeletonRest(Animator anim, Transform[] all)
        {
            var sk = anim.avatar.humanDescription.skeleton;
            if (sk == null || sk.Length == 0) return;
            var byName = new Dictionary<string, Transform>();
            foreach (var t in all) if (t != anim.transform && !byName.ContainsKey(t.name)) byName[t.name] = t;
            foreach (var b in sk)
            {
                Transform t;
                if (b.name == null || !byName.TryGetValue(b.name, out t)) continue;
                t.localPosition = b.position; t.localRotation = b.rotation;
            }
        }

        static AnimationClip Record(NxDance d, Animator anim, Options opt, List<string> log, out HumanPoseHandler handler)
        {
            Transform root = anim.transform;
            Quaternion rootRot = root.rotation, rootInv = Quaternion.Inverse(rootRot);

            // ---- Datei-Skelett: Reihenfolge Eltern vor Kindern
            int nb = d.bones.Count;
            var index = new Dictionary<string, int>();
            for (int i = 0; i < nb; i++) if (!index.ContainsKey(d.bones[i].name)) index[d.bones[i].name] = i;
            var parentIdx = new int[nb];
            for (int i = 0; i < nb; i++) { int p; parentIdx[i] = d.bones[i].parent != null && index.TryGetValue(d.bones[i].parent, out p) && p != i ? p : -1; }
            var order = new List<int>();
            var state = new int[nb]; // 0 neu, 1 in Arbeit, 2 fertig
            for (int i = 0; i < nb; i++) Visit(i, parentIdx, state, order);
            var tracks = new Quaternion[nb][];
            for (int i = 0; i < nb; i++) { Quaternion[] q; tracks[i] = d.rot.TryGetValue(d.bones[i].name, out q) ? q : null; }
            foreach (var k in d.rot.Keys) if (!index.ContainsKey(k)) log.Add("Spur „" + k + "“ hat keinen Knochen im Skelett – ignoriert.");

            // ---- Avatar-Knochen: Zuordnung Datei-Knochen (oder nächster Humanoid-Vorfahre in der Datei)
            int boneCount = (int)HumanBodyBones.LastBone;
            var tf = new Transform[boneCount];
            var mapTo = new int[boneCount];
            var restRot = new Quaternion[boneCount];
            var corr = new Quaternion[boneCount];
            var hasCorr = new bool[boneCount];
            var restPos = new Vector3[boneCount];
            for (int b = 0; b < boneCount; b++)
            {
                tf[b] = anim.GetBoneTransform((HumanBodyBones)b);
                mapTo[b] = -1;
                corr[b] = Quaternion.identity;
                if (tf[b] == null) continue;
                restRot[b] = rootInv * tf[b].rotation;
                restPos[b] = rootInv * (tf[b].position - root.position);
                for (int h = b; h >= 0; h = HumanTrait.GetParentBone(h))
                {
                    int fi;
                    if (index.TryGetValue(((HumanBodyBones)h).ToString(), out fi)) { mapTo[b] = fi; break; }
                }
                if (mapTo[b] < 0) log.Add("Knochen " + (HumanBodyBones)b + ": kein passender Datei-Knochen – bleibt in Ruhe.");
            }
            // Richtungs-Angleichung (nur Gliedmaßen); Knochen ohne eigene Angleichung erben die ihres Humanoid-Elternteils
            for (int r = 0; r < DirChild.GetLength(0); r++)
            {
                int b = (int)DirChild[r, 0], c = (int)DirChild[r, 1];
                NxBone fb = d.Bone(((HumanBodyBones)b).ToString()), fc = d.Bone(((HumanBodyBones)c).ToString());
                if (tf[b] == null || tf[c] == null || fb == null || fc == null) continue;
                Vector3 av = restPos[c] - restPos[b], fv = fc.rest - fb.rest;
                if (av.sqrMagnitude < 1e-10f || fv.sqrMagnitude < 1e-10f) continue;
                corr[b] = Quaternion.FromToRotation(av, fv); hasCorr[b] = true;
            }
            var chain = new int[boneCount];
            for (int b = 0; b < boneCount; b++)
            {
                if (tf[b] == null || hasCorr[b]) continue;
                for (int h = HumanTrait.GetParentBone(b); h >= 0; h = HumanTrait.GetParentBone(h))
                    if (hasCorr[h]) { corr[b] = corr[h]; break; }
            }
            // Avatar-Knochen nach Tiefe sortieren (Eltern zuerst setzen)
            var sorted = new List<int>();
            for (int b = 0; b < boneCount; b++) if (tf[b] != null) { sorted.Add(b); chain[b] = Depth(tf[b], root); }
            sorted.Sort((x, y) => chain[x].CompareTo(chain[y]));

            // ---- Maßstab der Hüfte
            Transform hips = tf[(int)HumanBodyBones.Hips];
            float scale = 0f;
            NxBone fh = d.Bone("Hips"), fhead = d.Bone("Head");
            if (fh != null && fh.rest.y > 0.05f) scale = restPos[(int)HumanBodyBones.Hips].y / fh.rest.y;
            else if (fhead != null && fhead.rest.y > 0.1f && tf[(int)HumanBodyBones.Head] != null) scale = restPos[(int)HumanBodyBones.Head].y / fhead.rest.y;
            if (scale <= 0f) { scale = restPos[(int)HumanBodyBones.Hips].y / 0.53f; log.Add("Hüfthöhe der Datei fehlt – Schätzung (Hüfte ≈ 53 % der Körperhöhe)."); }
            if (d.hipsPos == null) log.Add("Keine Hüft-Positionen in der Datei – Hüfte bleibt an ihrer Ruhe-Stelle.");
            log.Add("Maßstab Hüfte: " + scale.ToString("0.000") + " m je Datei-Einheit.");

            // ---- Aufnahme
            handler = new HumanPoseHandler(anim.avatar, root);
            var pose = new HumanPose { muscles = new float[HumanTrait.MuscleCount] };
            int muscles = HumanTrait.MuscleCount, n = d.frames;
            var mv = new float[muscles][];
            for (int m = 0; m < muscles; m++) mv[m] = new float[n];
            var rt = new float[3][]; var rq = new float[4][];
            for (int k = 0; k < 3; k++) rt[k] = new float[n];
            for (int k = 0; k < 4; k++) rq[k] = new float[n];
            var W = new Quaternion[nb];
            Quaternion prevQ = Quaternion.identity;
            for (int f = 0; f < n; f++)
            {
                if ((f & 63) == 0 && EditorUtility.DisplayCancelableProgressBar("Tanz-Import", "Bild " + f + " von " + n, f / (float)n))
                    throw new OperationCanceledException("Abgebrochen.");
                foreach (int i in order)
                {
                    Quaternion q = tracks[i] != null ? tracks[i][f] : Quaternion.identity;
                    W[i] = parentIdx[i] >= 0 ? W[parentIdx[i]] * q : q;
                }
                foreach (int b in sorted)
                {
                    Quaternion w = mapTo[b] >= 0 ? W[mapTo[b]] : Quaternion.identity;
                    tf[b].rotation = rootRot * (w * corr[b] * restRot[b]);
                }
                if (d.hipsPos != null && hips != null) hips.position = root.position + rootRot * (d.hipsPos[f] * scale);
                handler.GetHumanPose(ref pose);
                for (int m = 0; m < muscles; m++) mv[m][f] = pose.muscles[m];
                Quaternion bq = pose.bodyRotation;
                if (f > 0 && Quaternion.Dot(prevQ, bq) < 0f) bq = new Quaternion(-bq.x, -bq.y, -bq.z, -bq.w);
                prevQ = bq;
                rt[0][f] = pose.bodyPosition.x; rt[1][f] = pose.bodyPosition.y; rt[2][f] = pose.bodyPosition.z;
                rq[0][f] = bq.x; rq[1][f] = bq.y; rq[2][f] = bq.z; rq[3][f] = bq.w;
            }
            EditorUtility.ClearProgressBar();

            // ---- Clip
            var clip = new AnimationClip { name = "Motion", frameRate = d.fps };
            float dt = d.Dt;
            string[] rtn = { "RootT.x", "RootT.y", "RootT.z" }, rqn = { "RootQ.x", "RootQ.y", "RootQ.z", "RootQ.w" };
            for (int k = 0; k < 3; k++) clip.SetCurve("", typeof(Animator), rtn[k], Curve(rt[k], dt));
            for (int k = 0; k < 4; k++) clip.SetCurve("", typeof(Animator), rqn[k], Curve(rq[k], dt));
            int dropped = 0;
            for (int m = 0; m < muscles; m++)
            {
                string mn = HumanTrait.MuscleName[m];
                if (opt.dropEyeJaw && IsEyeJaw(mn)) { dropped++; continue; }
                clip.SetCurve("", typeof(Animator), MuscleAttribute(mn), Curve(mv[m], dt));
            }
            if (dropped > 0) log.Add(dropped + " Augen-/Kiefer-Kurven weggelassen.");
            if (opt.faceCurves && opt.face != null) AddMorphCurves(clip, d, opt.face, root, log);
            ApplySettings(clip);
            return clip;
        }

        static void Visit(int i, int[] parent, int[] state, List<int> order)
        {
            if (state[i] == 2) return;
            if (state[i] == 1) { parent[i] = -1; return; } // Kreis im Skelett → als Wurzel behandeln
            state[i] = 1;
            if (parent[i] >= 0) Visit(parent[i], parent, state, order);
            state[i] = 2; order.Add(i);
        }

        static int Depth(Transform t, Transform root)
        {
            int n = 0;
            for (Transform p = t; p != null && p != root; p = p.parent) n++;
            return n;
        }

        static bool IsEyeJaw(string muscle)
        {
            return muscle.IndexOf(" Eye ", StringComparison.Ordinal) >= 0 || muscle.StartsWith("Jaw ", StringComparison.Ordinal);
        }

        /// <summary>
        /// HumanTrait.MuscleName → Kurven-Name im Clip. Körper-Muskeln sind gleich ("Left Arm Down-Up"); Finger heißen im Clip
        /// anders: "Left Index 1 Stretched" → "LeftHand.Index.1 Stretched", "Left Index Spread" → "LeftHand.Index.Spread".
        /// </summary>
        public static string MuscleAttribute(string muscle)
        {
            string[] fingers = { "Thumb", "Index", "Middle", "Ring", "Little" };
            foreach (string side in new[] { "Left", "Right" })
                foreach (string fi in fingers)
                {
                    string pre = side + " " + fi + " ";
                    if (muscle.StartsWith(pre, StringComparison.Ordinal))
                    {
                        string rest = muscle.Substring(pre.Length);           // "1 Stretched" oder "Spread"
                        int sp = rest.IndexOf(' ');
                        if (sp > 0 && char.IsDigit(rest[0])) return side + "Hand." + fi + "." + rest.Substring(0, sp) + rest.Substring(sp);
                        return side + "Hand." + fi + "." + rest;
                    }
                }
            return muscle;
        }

        /// <summary>Bake Into Pose (Drehung, Y, XZ) auf Basis „Original“, Schleife aus.</summary>
        public static void ApplySettings(AnimationClip clip)
        {
            var s = AnimationUtility.GetAnimationClipSettings(clip);
            s.loopTime = false;
            s.loopBlend = false;
            s.loopBlendOrientation = true;     // Root Transform Rotation: Bake Into Pose
            s.loopBlendPositionY = true;       // Root Transform Position (Y): Bake Into Pose
            s.loopBlendPositionXZ = true;      // Root Transform Position (XZ): Bake Into Pose
            s.keepOriginalOrientation = true;  // Based Upon: Original
            s.keepOriginalPositionY = true;
            s.keepOriginalPositionXZ = true;
            AnimationUtility.SetAnimationClipSettings(clip, s);
        }

        // ------------------------------------------------------------------------------------------------ Morphs
        /// <summary>Morph-Spuren → blendShape.&lt;Name&gt;-Kurven (0–1 → 0–100). Genau eine Spur je Blendshape; Doppelte werden gemeldet.</summary>
        public static int AddMorphCurves(AnimationClip clip, NxDance d, SkinnedMeshRenderer face, Transform root, List<string> log)
        {
            var mesh = face.sharedMesh;
            if (mesh == null || mesh.blendShapeCount == 0) { log.Add("Gesichts-Mesh hat keine Blendshapes."); return 0; }
            string path = AnimationUtility.CalculateTransformPath(face.transform, root);
            var used = new HashSet<string>();
            int count = 0;
            float dt = d.Dt;
            foreach (var m in d.morphs)
            {
                string target = string.IsNullOrEmpty(m.target) ? m.name : m.target;
                if (mesh.GetBlendShapeIndex(target) < 0) { log.Add("Morph „" + m.name + "“: Blendshape „" + target + "“ fehlt im Mesh – übersprungen."); continue; }
                if (!used.Add(target)) { log.Add("Morph „" + m.name + "“: Blendshape „" + target + "“ ist schon belegt – übersprungen (sonst doppelt stark)."); continue; }
                if (target != m.name && mesh.GetBlendShapeIndex(m.name) >= 0)
                    log.Add("Achtung: Mesh hat „" + m.name + "“ und „" + target + "“ – nur „" + target + "“ wird animiert (gleiche Form in zwei Sprachen?).");
                bool any = false;
                var v = new float[m.values.Length];
                for (int i = 0; i < v.Length; i++) { v[i] = Mathf.Clamp01(m.values[i]) * 100f; if (v[i] > 0f) any = true; }
                if (!any) continue;
                clip.SetCurve(path, typeof(SkinnedMeshRenderer), "blendShape." + target, Curve(v, dt));
                count++;
            }
            log.Add(count + " Blendshape-Kurven auf „" + path + "“.");
            return count;
        }

        // ------------------------------------------------------------------------------------------------ Kamera
        /// <summary>
        /// Generischer Clip für das Kamera-Rig: Wurzel (Animator) → "Target" (Position/Drehung) → "Distance" (180° um Y,
        /// lokale z = −distance) → "Camera" (field of view). Werte in Metern, Unity-Achsen, Bezug = Wurzel des Rigs.
        /// </summary>
        public static AnimationClip BuildCameraClip(NxDance d)
        {
            if (!d.hasCamera) return null;
            var clip = new AnimationClip { name = "Camera", frameRate = d.fps };
            TransformCurves(clip, CamTarget, d.camPos, d.camRot, d.Dt);
            var z = new float[d.frames];
            for (int i = 0; i < z.Length; i++) z[i] = -d.camDist[i];
            clip.SetCurve(CamDistance, typeof(Transform), "m_LocalPosition.z", Curve(z, d.Dt));
            var fov = new float[d.frames];
            for (int i = 0; i < fov.Length; i++) fov[i] = Mathf.Clamp(d.camFov[i], 1f, 179f);
            clip.SetCurve(CamCamera, typeof(Camera), "field of view", Curve(fov, d.Dt));
            SetLoopOff(clip);
            return clip;
        }

        /// <summary>Generischer Clip für die Requisite: Wurzel (Animator) → "Prop" (Position/Drehung).</summary>
        public static AnimationClip BuildPropClip(NxDance d)
        {
            if (!d.hasProp) return null;
            var clip = new AnimationClip { name = "Prop", frameRate = d.fps };
            TransformCurves(clip, PropPath, d.propPos, d.propRot, d.Dt);
            SetLoopOff(clip);
            return clip;
        }

        static void SetLoopOff(AnimationClip clip)
        {
            var s = AnimationUtility.GetAnimationClipSettings(clip);
            s.loopTime = false;
            AnimationUtility.SetAnimationClipSettings(clip, s);
        }

        static void TransformCurves(AnimationClip clip, string path, Vector3[] pos, Quaternion[] rot, float dt)
        {
            int n = pos.Length;
            var px = new float[n]; var py = new float[n]; var pz = new float[n];
            var qx = new float[n]; var qy = new float[n]; var qz = new float[n]; var qw = new float[n];
            Quaternion prev = Quaternion.identity;
            for (int i = 0; i < n; i++)
            {
                px[i] = pos[i].x; py[i] = pos[i].y; pz[i] = pos[i].z;
                Quaternion q = rot[i];
                if (i > 0 && Quaternion.Dot(prev, q) < 0f) q = new Quaternion(-q.x, -q.y, -q.z, -q.w);
                prev = q;
                qx[i] = q.x; qy[i] = q.y; qz[i] = q.z; qw[i] = q.w;
            }
            clip.SetCurve(path, typeof(Transform), "m_LocalPosition.x", Curve(px, dt));
            clip.SetCurve(path, typeof(Transform), "m_LocalPosition.y", Curve(py, dt));
            clip.SetCurve(path, typeof(Transform), "m_LocalPosition.z", Curve(pz, dt));
            clip.SetCurve(path, typeof(Transform), "m_LocalRotation.x", Curve(qx, dt));
            clip.SetCurve(path, typeof(Transform), "m_LocalRotation.y", Curve(qy, dt));
            clip.SetCurve(path, typeof(Transform), "m_LocalRotation.z", Curve(qz, dt));
            clip.SetCurve(path, typeof(Transform), "m_LocalRotation.w", Curve(qw, dt));
            clip.EnsureQuaternionContinuity();
        }

        /// <summary>Erzeugt das Kamera-Rig in der Szene (Undo-fähig). Gibt die Wurzel zurück.</summary>
        public static GameObject CreateCameraRig(NxDance d, RuntimeAnimatorController controller, RenderTexture target, Transform parent)
        {
            var rootGo = new GameObject("NexusDanceCamera");
            Undo.RegisterCreatedObjectUndo(rootGo, "Kamera-Rig erstellen");
            if (parent != null) { rootGo.transform.SetParent(parent, false); }
            var animator = rootGo.AddComponent<Animator>();
            animator.applyRootMotion = false;
            animator.runtimeAnimatorController = controller;
            var tgt = new GameObject("Target").transform; tgt.SetParent(rootGo.transform, false);
            var dist = new GameObject("Distance").transform; dist.SetParent(tgt, false);
            dist.localRotation = Quaternion.Euler(0f, 180f, 0f);
            var camGo = new GameObject("Camera"); camGo.transform.SetParent(dist, false);
            var cam = camGo.AddComponent<Camera>();
            if (d != null && d.hasCamera)
            {
                tgt.localPosition = d.camPos[0]; tgt.localRotation = d.camRot[0];
                dist.localPosition = new Vector3(0f, 0f, -d.camDist[0]);
                cam.fieldOfView = Mathf.Clamp(d.camFov[0], 1f, 179f);
            }
            cam.nearClipPlane = 0.05f;
            cam.targetTexture = target;
            cam.enabled = target != null; // ohne RenderTexture würde die Kamera sonst ins Bild der Spieler:innen rendern
            return rootGo;
        }

        // ------------------------------------------------------------------------------------------------ Kurven
        /// <summary>Ein Schlüssel je Bild, lineare Tangenten; konstante Spuren werden auf zwei Schlüssel gekürzt.</summary>
        public static AnimationCurve Curve(float[] v, float dt)
        {
            int n = v.Length;
            bool constant = true;
            for (int i = 1; i < n && constant; i++) if (Mathf.Abs(v[i] - v[0]) > 1e-6f) constant = false;
            if (constant)
            {
                float end = Mathf.Max(dt, (n - 1) * dt);
                return new AnimationCurve(new Keyframe(0f, v.Length > 0 ? v[0] : 0f, 0f, 0f), new Keyframe(end, v.Length > 0 ? v[0] : 0f, 0f, 0f));
            }
            var k = new Keyframe[n];
            for (int i = 0; i < n; i++)
            {
                float inT = i > 0 ? (v[i] - v[i - 1]) / dt : 0f;
                float outT = i < n - 1 ? (v[i + 1] - v[i]) / dt : 0f;
                if (i == 0) inT = outT;
                if (i == n - 1) outT = inT;
                k[i] = new Keyframe(i * dt, v[i], inT, outT);
            }
            return new AnimationCurve(k);
        }
    }
}
#endif
