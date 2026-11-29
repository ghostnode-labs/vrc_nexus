// GhostNode – Tanz-Import: Export-Profil „MMD-Station (Welt)“. Eigene Umsetzung.
// Legt in einem Ordner an:  Motion_<n>.anim + Station_<n>.controller (State „Motion“, Tracking → Animation; danach „Ende“,
// Tracking → zurück) + NPC_<n>.controller (Vorschau-Figur), Camera.anim + Camera.controller (State „Camera Motion“),
// Prop.anim + Prop.controller (State „Prop Motion“), TrackingReset.controller („Steuerung zurück“), credits.txt.
// Die Controller enthalten nur Standard-Unity-Teile plus die VRChat-Tracking-Steuerung (keine eigenen Komponenten, keine
// Gesture-/Playable-Layer-Steuerung). Die Tracking-Steuerung wird per Reflexion gesucht, damit diese Datei auch ohne
// VRChat-SDK kompiliert (dann fehlt nur die Steuerung – es gibt eine Warnung).
// Konzept studiert (kein Code übernommen): Aufbau der Booth-Station „VRC_MikuMikuDanceStation“ (Aparche) laut Anleitung.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;

namespace GhostNode.Dance.EditorTools
{
    public static class NxExport
    {
        public const string StateMotion = "Motion", StateEnd = "Ende", StateIdle = "Idle", StateCamera = "Camera Motion", StateProp = "Prop Motion";

        public sealed class Position
        {
            public NxDance dance;
            public Animator avatar;   // Avatar, auf dem aufgenommen wird (darf für alle Positionen derselbe sein)
        }

        public sealed class Settings
        {
            public bool writeDefaults = true;
            public bool dropEyeJaw = true;
            public bool useAvatarRestPose = true;
            public SkinnedMeshRenderer face;
            public bool faceCurves = true;
            public AudioClip music;
        }

        /// <summary>Wandelt einen absoluten Ordner in einen Projekt-Pfad „Assets/…“ (null, wenn außerhalb des Projekts).</summary>
        public static string ToAssetPath(string abs)
        {
            if (string.IsNullOrEmpty(abs)) return null;
            string full = Path.GetFullPath(abs).Replace('\\', '/').TrimEnd('/');
            string assets = Path.GetFullPath(Application.dataPath).Replace('\\', '/').TrimEnd('/');
            if (full == assets) return "Assets";
            if (full.StartsWith(assets + "/", StringComparison.OrdinalIgnoreCase)) return "Assets" + full.Substring(assets.Length);
            return null;
        }

        /// <summary>Exportiert alles; gibt die Meldungen zurück. Vorhandene Dateien werden ersetzt, ihre GUID bleibt erhalten.</summary>
        public static List<string> ExportStation(string folder, List<Position> positions, Settings set)
        {
            var log = new List<string>();
            if (positions == null || positions.Count == 0) throw new InvalidOperationException("Keine Position.");
            Directory.CreateDirectory(folder);
            AssetDatabase.Refresh();
            NxDance main = positions[0].dance;
            bool tracking = TrackingControlType() != null;
            if (!tracking) log.Add("Warnung: VRChat-Tracking-Steuerung (VRCAnimatorTrackingControl) nicht gefunden – Controller ohne Tracking-Umschaltung. VRChat-SDK installiert?");

            for (int i = 0; i < positions.Count; i++)
            {
                var p = positions[i];
                int n = i + 1;
                var opt = new NxClips.Options { useAvatarRestPose = set.useAvatarRestPose, dropEyeJaw = set.dropEyeJaw, face = set.face, faceCurves = set.faceCurves };
                var plog = new List<string>();
                var clip = NxClips.BakeHumanoid(p.dance, p.avatar, opt, plog);
                clip.name = "Motion_" + n;
                foreach (var l in plog) log.Add("Position " + n + ": " + l);
                clip = SaveClip(clip, folder + "/Motion_" + n + ".anim");
                bool face = set.faceCurves && set.face != null && p.dance.morphs.Count > 0;
                BuildStationController(folder + "/Station_" + n + ".controller", clip, set.writeDefaults, face);
                BuildPlayController(folder + "/NPC_" + n + ".controller", clip, StateMotion, set.writeDefaults);
                log.Add("Position " + n + ": Motion_" + n + ".anim, Station_" + n + ".controller, NPC_" + n + ".controller");
            }

            NxDance camSrc = null, propSrc = null;
            foreach (var p in positions) { if (camSrc == null && p.dance.hasCamera) camSrc = p.dance; if (propSrc == null && p.dance.hasProp) propSrc = p.dance; }
            if (camSrc != null)
            {
                var cc = SaveClip(NxClips.BuildCameraClip(camSrc), folder + "/Camera.anim");
                BuildPlayController(folder + "/Camera.controller", cc, StateCamera, set.writeDefaults);
                log.Add("Kamera: Camera.anim, Camera.controller (State „" + StateCamera + "“)");
            }
            else log.Add("Keine Kamera in den Dateien.");
            if (propSrc != null)
            {
                var pc = SaveClip(NxClips.BuildPropClip(propSrc), folder + "/Prop.anim");
                BuildPlayController(folder + "/Prop.controller", pc, StateProp, set.writeDefaults);
                log.Add("Requisite: Prop.anim, Prop.controller (Objekt-Pfad „" + NxClips.PropPath + "“)");
            }
            BuildResetController(folder + "/TrackingReset.controller", set.writeDefaults);
            log.Add("TrackingReset.controller (für die Station „Steuerung zurück“)");

            File.WriteAllText(folder + "/credits.txt", Credits(positions, set.music), new UTF8Encoding(false));
            AssetDatabase.ImportAsset(folder + "/credits.txt");
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            log.Add("credits.txt geschrieben – bitte Nutzungsbedingungen der Autor:innen prüfen.");
            log.Add("Norm-Augenhöhe für die Station: " + main.eyeHeightM.ToString("0.00") + " m; Länge: " + main.Length.ToString("0.00") + " s.");
            return log;
        }

        static string Credits(List<Position> positions, AudioClip music)
        {
            var sb = new StringBuilder();
            sb.AppendLine("Credits – erstellt mit VRC Nexus Tanz-Studio (GhostNode)");
            sb.AppendLine();
            for (int i = 0; i < positions.Count; i++)
            {
                var d = positions[i].dance;
                sb.AppendLine("Position " + (i + 1) + ": " + Path.GetFileName(d.path));
                Line(sb, "  Motion", d.crMotion, d.srcMotion);
                if (i == 0 || d.hasCamera) Line(sb, "  Kamera", d.crCamera, d.srcCamera);
                Line(sb, "  Musik", d.crMusic, "");
                Line(sb, "  Bühne", d.crStage, "");
                if (d.hasProp) Line(sb, "  Requisite", "", d.srcProp);
                if (!string.IsNullOrEmpty(d.crNote)) sb.AppendLine("  Hinweis: " + d.crNote);
            }
            if (music != null) sb.AppendLine("Musik-Datei: " + music.name);
            sb.AppendLine();
            sb.AppendLine("Bitte die Nutzungsbedingungen der Motion-, Kamera-, Musik- und Bühnen-Autor:innen beachten");
            sb.AppendLine("(viele verbieten Weitergabe, Verkauf oder bestimmte Nutzungen) und sie in der Welt sichtbar nennen.");
            return sb.ToString();
        }

        static void Line(StringBuilder sb, string label, string credit, string source)
        {
            string v = !string.IsNullOrEmpty(credit) ? credit : "";
            if (!string.IsNullOrEmpty(source)) v = v.Length > 0 ? v + " (" + source + ")" : "(" + source + ")";
            sb.AppendLine(label + ": " + (v.Length > 0 ? v : "– bitte eintragen –"));
        }

        /// <summary>Speichert einen Clip; existiert die Datei schon, wird ihr Inhalt ersetzt (GUID und Verweise bleiben).</summary>
        public static AnimationClip SaveClip(AnimationClip clip, string path)
        {
            var old = AssetDatabase.LoadAssetAtPath<AnimationClip>(path);
            if (old == null) { AssetDatabase.CreateAsset(clip, path); return clip; }
            string name = old.name;
            EditorUtility.CopySerialized(clip, old);
            old.name = name;
            EditorUtility.SetDirty(old);
            UnityEngine.Object.DestroyImmediate(clip);
            return old;
        }

        /// <summary>Lädt oder erstellt einen Controller und leert ihn (eine leere Basis-Ebene, keine Parameter). GUID bleibt erhalten.</summary>
        static AnimatorStateMachine EmptyController(string path, out AnimatorController ctrl)
        {
            ctrl = AssetDatabase.LoadAssetAtPath<AnimatorController>(path);
            if (ctrl == null) ctrl = AnimatorController.CreateAnimatorControllerAtPath(path);
            while (ctrl.layers.Length > 1) ctrl.RemoveLayer(ctrl.layers.Length - 1);
            if (ctrl.layers.Length == 0) ctrl.AddLayer("Base Layer");
            foreach (var p in ctrl.parameters) ctrl.RemoveParameter(p);
            var sm = ctrl.layers[0].stateMachine;
            foreach (var s in sm.states) sm.RemoveState(s.state);
            foreach (var s in sm.stateMachines) sm.RemoveStateMachine(s.stateMachine);
            foreach (var t in sm.anyStateTransitions) sm.RemoveAnyStateTransition(t);
            foreach (var t in sm.entryTransitions) sm.RemoveEntryTransition(t);
            foreach (var b in sm.behaviours) UnityEngine.Object.DestroyImmediate(b, true);
            sm.behaviours = new StateMachineBehaviour[0];
            return sm;
        }

        /// <summary>Stations-Controller: „Motion“ (Standard, Tracking → Animation) → nach Ende des Clips „Ende“ (Tracking → zurück).</summary>
        static void BuildStationController(string path, AnimationClip clip, bool wd, bool face)
        {
            AnimatorController ctrl;
            var sm = EmptyController(path, out ctrl);
            var motion = sm.AddState(StateMotion, new Vector3(300, 0, 0));
            motion.motion = clip; motion.writeDefaultValues = wd;
            sm.defaultState = motion;
            AddTracking(motion, true, face);
            var end = sm.AddState(StateEnd, new Vector3(300, 100, 0));
            end.writeDefaultValues = wd;
            AddTracking(end, false, face);
            var tr = motion.AddTransition(end);
            tr.hasExitTime = true; tr.exitTime = 1f; tr.duration = 0f; tr.hasFixedDuration = true;
            EditorUtility.SetDirty(ctrl);
        }

        /// <summary>Welt-Controller (Kamera, Requisite, NPC): „Idle“ (Standard, leer) und ein Zustand mit dem Clip; die Station spielt ihn per Animator.Play.</summary>
        static void BuildPlayController(string path, AnimationClip clip, string state, bool wd)
        {
            AnimatorController ctrl;
            var sm = EmptyController(path, out ctrl);
            var idle = sm.AddState(StateIdle, new Vector3(300, 0, 0));
            idle.writeDefaultValues = wd;
            sm.defaultState = idle;
            var play = sm.AddState(state, new Vector3(300, 100, 0));
            play.motion = clip; play.writeDefaultValues = wd;
            EditorUtility.SetDirty(ctrl);
        }

        /// <summary>Reset-Controller: ein Zustand, der alle Körperteile auf Tracking zurückstellt.</summary>
        static void BuildResetController(string path, bool wd)
        {
            AnimatorController ctrl;
            var sm = EmptyController(path, out ctrl);
            var st = sm.AddState("Reset", new Vector3(300, 0, 0));
            st.writeDefaultValues = wd;
            sm.defaultState = st;
            AddTracking(st, false, true);
            EditorUtility.SetDirty(ctrl);
        }

        static Type _trackingType;
        static bool _trackingSearched;

        /// <summary>Sucht die VRChat-Tracking-Steuerung (Avatars-SDK: VRCAnimatorTrackingControl; sonst SDKBase-Basisklasse, falls nicht abstrakt).</summary>
        public static Type TrackingControlType()
        {
            if (_trackingSearched) return _trackingType;
            _trackingSearched = true;
            string[] names = { "VRC.SDK3.Avatars.Components.VRCAnimatorTrackingControl", "VRC.SDKBase.VRC_AnimatorTrackingControl" };
            foreach (string n in names)
                foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
                {
                    var t = asm.GetType(n, false);
                    if (t != null && !t.IsAbstract && typeof(StateMachineBehaviour).IsAssignableFrom(t)) { _trackingType = t; return t; }
                }
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type[] types;
                try { types = asm.GetTypes(); } catch (ReflectionTypeLoadException e) { types = e.Types; }
                foreach (var t in types)
                    if (t != null && t.Name == "VRCAnimatorTrackingControl" && !t.IsAbstract && typeof(StateMachineBehaviour).IsAssignableFrom(t)) { _trackingType = t; return t; }
            }
            return null;
        }

        /// <summary>
        /// Hängt die Tracking-Steuerung an: animation = true → Kopf, Hände, Hüfte, Füße, Finger auf „Animation“ (Augen und Mund
        /// nur, wenn der Clip Gesichts-Kurven hat – sonst „No Change“, damit Blinzeln/Visemes bleiben); false → alles auf „Tracking“.
        /// </summary>
        static void AddTracking(AnimatorState st, bool animation, bool face)
        {
            var t = TrackingControlType();
            if (t == null) return;
            var b = st.AddStateMachineBehaviour(t);
            foreach (var f in t.GetFields(BindingFlags.Public | BindingFlags.Instance))
            {
                if (!f.FieldType.IsEnum || !f.Name.StartsWith("tracking", StringComparison.Ordinal)) continue;
                bool faceField = f.Name == "trackingEyes" || f.Name == "trackingMouth";
                string want = !animation ? "Tracking" : (faceField && !face ? "NoChange" : "Animation");
                if (Enum.IsDefined(f.FieldType, want)) f.SetValue(b, Enum.Parse(f.FieldType, want));
            }
            EditorUtility.SetDirty(b);
        }

        /// <summary>UdonSharp 1.x: Proxy-Werte in das UdonBehaviour übernehmen (per Reflexion; fehlt die Methode, passiert nichts).</summary>
        static void CopyProxyToUdon(Component proxy)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                var t = asm.GetType("UdonSharpEditor.UdonSharpEditorUtility", false);
                if (t == null) continue;
                foreach (var m in t.GetMethods(BindingFlags.Public | BindingFlags.Static))
                {
                    if (m.Name != "CopyProxyToUdon") continue;
                    var ps = m.GetParameters();
                    if (ps.Length < 1 || !ps[0].ParameterType.IsInstanceOfType(proxy)) continue;
                    var args = new object[ps.Length];
                    args[0] = proxy;
                    for (int i = 1; i < ps.Length; i++) args[i] = ps[i].HasDefaultValue ? ps[i].DefaultValue : null;
                    try { m.Invoke(null, args); } catch (Exception e) { Debug.LogWarning("[Tanz-Import] CopyProxyToUdon: " + e.Message); }
                    return;
                }
            }
        }

        /// <summary>
        /// Trägt Länge, Norm-Augenhöhe und Musik in eine NexusDanceStation in der Szene ein (über SerializedObject, ohne
        /// Compile-Abhängigkeit auf UdonSharp). Gibt eine Meldung zurück.
        /// </summary>
        public static string ApplyToStation(GameObject go, NxDance d, AudioClip music)
        {
            if (go == null) return "Keine Station gewählt.";
            Component station = null;
            foreach (var c in go.GetComponents<MonoBehaviour>())
                if (c != null && c.GetType().Name == "NexusDanceStation") { station = c; break; }
            if (station == null) return "Am Objekt ist kein NexusDanceStation-Skript.";
            var so = new SerializedObject(station);
            var dur = so.FindProperty("duration");
            var eye = so.FindProperty("normEyeHeight");
            if (dur != null) dur.floatValue = d.Length;
            if (eye != null) eye.floatValue = d.eyeHeightM;
            so.ApplyModifiedProperties();
            CopyProxyToUdon(station);
            var mus = so.FindProperty("music");
            var src = mus != null ? mus.objectReferenceValue as AudioSource : null;
            if (src != null && music != null) { Undo.RecordObject(src, "Musik setzen"); src.clip = music; src.playOnAwake = false; src.loop = false; EditorUtility.SetDirty(src); }
            if (src == null && music != null) return "Länge/Augenhöhe eingetragen; Feld „music“ (AudioSource) der Station ist leer – Musik bitte dort zuweisen.";
            return "Eingetragen: Länge " + d.Length.ToString("0.00") + " s, Augenhöhe " + d.eyeHeightM.ToString("0.00") + " m" + (src != null && music != null ? ", Musik " + music.name : "") + ".";
        }
    }
}
#endif
