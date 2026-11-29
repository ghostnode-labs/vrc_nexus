// GhostNode – Fenster „Tools ▸ VRC Nexus ▸ Tanz-Import“ (Unity 2022.3, nur Editor). Eigene Umsetzung.
// Lädt eine *.nexusdance.json aus VRC Nexus (Tanz-Studio → Export für Unity) und erzeugt daraus Unity-Clips:
// Humanoid-Tanz (für jeden Avatar), Gesichts-Kurven, Kamera-Rig-Clip, Requisiten-Clip – und das Export-Profil
// „MMD-Station (Welt)“ für die eigene Station NexusDanceStation. Kein MMD4Mecanim, keine fremden Pakete nötig.
// Nichts wird hochgeladen oder gesendet; das Fenster legt nur Dateien im eigenen Projekt an.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace GhostNode.Dance.EditorTools
{
    public class NexusDanceWindow : EditorWindow
    {
        string _path = "";
        NxDance _dance;
        string _error;
        Animator _avatar;
        SkinnedMeshRenderer _face;
        bool _faceCurves = true, _dropEyeJaw = true, _restPose = true, _writeDefaults = true, _avatarMenu = true;
        AudioClip _music;
        string _folder = "Assets/GhostNode/Dance/Export";
        GameObject _station;
        readonly List<string> _extraPaths = new List<string>();
        readonly List<NxDance> _extra = new List<NxDance>();
        readonly List<string> _log = new List<string>();
        Vector2 _scroll, _logScroll;

        [MenuItem("Tools/VRC Nexus/Tanz-Import")]
        public static void Open()
        {
            var w = GetWindow<NexusDanceWindow>("Tanz-Import");
            w.minSize = new Vector2(420, 520);
        }

        void OnGUI()
        {
            _scroll = EditorGUILayout.BeginScrollView(_scroll);
            EditorGUILayout.LabelField("VRC Nexus – Tanz-Import", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox("Datei aus VRC Nexus (Tanz-Studio → Export für Unity, *.nexusdance.json). Der Tanz wird auf deinem Avatar als Humanoid-Clip aufgenommen – kein MMD4Mecanim nötig.", MessageType.None);

            // ---------------------------------------------------------------- Datei
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("1. Datei", EditorStyles.boldLabel);
            using (new EditorGUILayout.HorizontalScope())
            {
                EditorGUILayout.SelectableLabel(string.IsNullOrEmpty(_path) ? "(keine Datei)" : _path, GUILayout.Height(EditorGUIUtility.singleLineHeight));
                if (GUILayout.Button("Öffnen …", GUILayout.Width(90)))
                {
                    string p = EditorUtility.OpenFilePanel("nexusdance.json öffnen", string.IsNullOrEmpty(_path) ? "" : Path.GetDirectoryName(_path), "json");
                    if (!string.IsNullOrEmpty(p)) Load(p);
                }
            }
            if (_error != null) EditorGUILayout.HelpBox(_error, MessageType.Error);
            if (_dance != null) Summary(_dance);

            // ---------------------------------------------------------------- Avatar
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("2. Avatar", EditorStyles.boldLabel);
            _avatar = (Animator)EditorGUILayout.ObjectField("Avatar (Animator)", _avatar, typeof(Animator), true);
            string avErr = _avatar != null ? NxClips.CheckAvatar(_avatar) : null;
            if (avErr != null) EditorGUILayout.HelpBox(avErr, MessageType.Error);
            else if (_avatar != null) EditorGUILayout.LabelField("Geschätzte Augenhöhe", NxClips.EstimateEyeHeight(_avatar).ToString("0.00") + " m");
            _restPose = EditorGUILayout.ToggleLeft(new GUIContent("Grundpose aus der Avatar-Einstellung (T-Pose) verwenden", "Sonst zählt die aktuelle Pose in der Szene als Ruhepose."), _restPose);
            _face = (SkinnedMeshRenderer)EditorGUILayout.ObjectField(new GUIContent("Gesichts-Mesh", "Mesh mit den Blendshapes (oft „Body“). Leer = keine Gesichts-Kurven."), _face, typeof(SkinnedMeshRenderer), true);
            if (_face == null && _avatar != null && GUILayout.Button("Gesichts-Mesh suchen")) _face = FindFace(_avatar);
            _faceCurves = EditorGUILayout.ToggleLeft("Gesichts-Kurven (Morphs → Blendshapes, 0–1 → 0–100)", _faceCurves);
            _dropEyeJaw = EditorGUILayout.ToggleLeft("Augen- und Kiefer-Kurven weglassen (stören oft)", _dropEyeJaw);

            // ---------------------------------------------------------------- Einzelne Clips
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("3. Clips einzeln", EditorStyles.boldLabel);
            bool ready = _dance != null && _avatar != null && avErr == null;
            using (new EditorGUI.DisabledScope(!ready))
                if (GUILayout.Button("Tanz-Clip (Humanoid) erstellen …", GUILayout.Height(28))) SaveDanceClip();
            using (new EditorGUILayout.HorizontalScope())
            {
                using (new EditorGUI.DisabledScope(_dance == null || !_dance.hasCamera))
                {
                    if (GUILayout.Button("Kamera-Clip …", GUILayout.Height(28))) SaveGeneric(NxClips.BuildCameraClip(_dance), "Camera");
                    if (GUILayout.Button("Kamera-Rig erstellen", GUILayout.Height(28))) CreateRig();
                }
                using (new EditorGUI.DisabledScope(_dance == null || !_dance.hasProp))
                    if (GUILayout.Button("Requisiten-Clip …", GUILayout.Height(28))) SaveGeneric(NxClips.BuildPropClip(_dance), "Prop");
            }

            // ---------------------------------------------------------------- Export-Profil
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("4. Export-Profil „MMD-Station (Welt)“", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox("Position 1 = die oben geladene Datei. Für Duette/Gruppen je Position eine weitere Datei hinzufügen (aufgenommen wird auf demselben Avatar).", MessageType.None);
            for (int i = 0; i < _extraPaths.Count; i++)
            {
                using (new EditorGUILayout.HorizontalScope())
                {
                    EditorGUILayout.LabelField("Position " + (i + 2), Path.GetFileName(_extraPaths[i]));
                    if (GUILayout.Button("Entfernen", GUILayout.Width(80))) { _extraPaths.RemoveAt(i); _extra.RemoveAt(i); GUIUtility.ExitGUI(); }
                }
            }
            if (GUILayout.Button("Position hinzufügen …"))
            {
                string p = EditorUtility.OpenFilePanel("Weitere Position (nexusdance.json)", string.IsNullOrEmpty(_path) ? "" : Path.GetDirectoryName(_path), "json");
                if (!string.IsNullOrEmpty(p))
                {
                    try { var d = NxDance.Load(p); _extraPaths.Add(p); _extra.Add(d); _log.Clear(); foreach (var wmsg in d.warnings) _log.Add(Path.GetFileName(p) + ": " + wmsg); }
                    catch (Exception e) { _error = Path.GetFileName(p) + ": " + e.Message; }
                }
            }
            _music = (AudioClip)EditorGUILayout.ObjectField("Musik", _music, typeof(AudioClip), false);
            _writeDefaults = EditorGUILayout.ToggleLeft("Write Defaults an (zum Rest der Controller passend wählen)", _writeDefaults);
            EditorGUILayout.LabelField("Gesture-Layer-Steuerung", "keine (wird nie angelegt)");
            using (new EditorGUILayout.HorizontalScope())
            {
                _folder = EditorGUILayout.TextField("Ordner", _folder);
                if (GUILayout.Button("…", GUILayout.Width(30)))
                {
                    string abs = EditorUtility.SaveFolderPanel("Export-Ordner (im Projekt)", Application.dataPath, "");
                    string rel = NxExport.ToAssetPath(abs);
                    if (rel != null) _folder = rel; else if (!string.IsNullOrEmpty(abs)) EditorUtility.DisplayDialog("Tanz-Import", "Der Ordner muss im Assets-Ordner des Projekts liegen.", "OK");
                }
            }
            using (new EditorGUI.DisabledScope(!ready))
                if (GUILayout.Button("MMD-Station exportieren", GUILayout.Height(32))) ExportStation();

            EditorGUILayout.Space();
            _station = (GameObject)EditorGUILayout.ObjectField(new GUIContent("Station in der Szene", "Objekt mit NexusDanceStation"), _station, typeof(GameObject), true);
            using (new EditorGUI.DisabledScope(_dance == null || _station == null))
                if (GUILayout.Button("Länge, Augenhöhe und Musik in die Station eintragen")) { _log.Clear(); _log.Add(NxExport.ApplyToStation(_station, _dance, _music)); }

            // ---------------------------------------------------------------- Avatar-Tanz
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("5. Export „Avatar-Tanz (Action-Ebene)“", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox("Für den eigenen Avatar (Avatar-Projekt): Datei 1 = Tanz 1, weitere Positionen = Tanz 2 … n. Die Clips kommen in die Action-Ebene, gesteuert über den Parameter „NexusDance“ (Int, 0 = Stopp). VRC Nexus startet den Tanz passend zur Musik per OSC – so tanzen auch Kopf und Hände, in VR und am Desktop.", MessageType.None);
            _avatarMenu = EditorGUILayout.ToggleLeft("Untermenü „Tanz“ im Expressions-Menü anlegen", _avatarMenu);
            using (new EditorGUI.DisabledScope(!ready))
                if (GUILayout.Button("Als Avatar-Tanz einrichten", GUILayout.Height(28))) ExportAvatar();

            // ---------------------------------------------------------------- Hinweise + Protokoll
            EditorGUILayout.Space();
            EditorGUILayout.HelpBox("Rechte: Motion, Kamera, Musik und Bühne gehören ihren Autor:innen. Nutzungsbedingungen beachten (viele verbieten Weitergabe oder bestimmte Nutzungen) und Credits in der Welt nennen – credits.txt wird mit exportiert.", MessageType.Info);
            if (_log.Count > 0)
            {
                EditorGUILayout.LabelField("Protokoll", EditorStyles.boldLabel);
                _logScroll = EditorGUILayout.BeginScrollView(_logScroll, GUILayout.MinHeight(80), GUILayout.MaxHeight(200));
                foreach (var l in _log) EditorGUILayout.LabelField(l, EditorStyles.wordWrappedLabel);
                EditorGUILayout.EndScrollView();
            }
            EditorGUILayout.EndScrollView();
        }

        void Load(string p)
        {
            _error = null; _log.Clear();
            try
            {
                _dance = NxDance.Load(p);
                _path = p;
                _dropEyeJaw = _dance.optDropEyeJaw;
                _writeDefaults = _dance.optWriteDefaults;
                foreach (var w in _dance.warnings) _log.Add(w);
            }
            catch (Exception e) { _dance = null; _error = e.Message; }
        }

        static void Summary(NxDance d)
        {
            EditorGUILayout.LabelField("Länge", d.Length.ToString("0.00") + " s · " + d.frames + " Bilder · " + d.fps + " fps");
            EditorGUILayout.LabelField("Inhalt", d.rot.Count + " Knochen-Spuren · " + d.morphs.Count + " Morphs · Kamera " + (d.hasCamera ? "ja" : "nein") + " · Requisite " + (d.hasProp ? "ja" : "nein"));
            if (!string.IsNullOrEmpty(d.srcMotion)) EditorGUILayout.LabelField("Quelle", d.srcMotion + (string.IsNullOrEmpty(d.srcModel) ? "" : " (" + d.srcModel + ")"));
            if (!string.IsNullOrEmpty(d.crMotion)) EditorGUILayout.LabelField("Motion von", d.crMotion);
            if (!string.IsNullOrEmpty(d.crCamera)) EditorGUILayout.LabelField("Kamera von", d.crCamera);
            if (!string.IsNullOrEmpty(d.crMusic)) EditorGUILayout.LabelField("Musik von", d.crMusic);
            EditorGUILayout.LabelField("Norm-Augenhöhe", d.eyeHeightM.ToString("0.00") + " m");
        }

        static SkinnedMeshRenderer FindFace(Animator a)
        {
            SkinnedMeshRenderer best = null;
            foreach (var r in a.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            {
                if (r.sharedMesh == null || r.sharedMesh.blendShapeCount == 0) continue;
                if (r.name == "Body") return r;
                if (best == null || r.sharedMesh.blendShapeCount > best.sharedMesh.blendShapeCount) best = r;
            }
            return best;
        }

        NxClips.Options Opt()
        {
            return new NxClips.Options { useAvatarRestPose = _restPose, dropEyeJaw = _dropEyeJaw, face = _face, faceCurves = _faceCurves };
        }

        void SaveDanceClip()
        {
            string p = EditorUtility.SaveFilePanelInProject("Tanz-Clip speichern", "Motion", "anim", "Ziel für den Humanoid-Clip");
            if (string.IsNullOrEmpty(p)) return;
            _log.Clear();
            try
            {
                var clip = NxClips.BakeHumanoid(_dance, _avatar, Opt(), _log);
                clip.name = Path.GetFileNameWithoutExtension(p);
                NxExport.SaveClip(clip, p);
                AssetDatabase.SaveAssets();
                _log.Add("Gespeichert: " + p);
            }
            catch (Exception e) { _log.Add("Fehler: " + e.Message); }
        }

        void SaveGeneric(AnimationClip clip, string name)
        {
            if (clip == null) return;
            string p = EditorUtility.SaveFilePanelInProject(name + "-Clip speichern", name, "anim", "Ziel für den Clip");
            if (string.IsNullOrEmpty(p)) { DestroyImmediate(clip); return; }
            NxExport.SaveClip(clip, p);
            AssetDatabase.SaveAssets();
            _log.Clear();
            _log.Add("Gespeichert: " + p + (name == "Prop" ? " – Objekt-Pfad „" + NxClips.PropPath + "“ unter dem Objekt mit dem Animator." : " – Pfade „" + NxClips.CamTarget + "/Distance/Camera“ unter dem Objekt mit dem Animator."));
        }

        void CreateRig()
        {
            RuntimeAnimatorController ctrl = AssetDatabase.LoadAssetAtPath<RuntimeAnimatorController>(_folder + "/Camera.controller");
            RenderTexture rt = null;
            if (AssetDatabase.IsValidFolder(_folder))
            {
                string rtPath = _folder + "/CameraView.renderTexture";
                rt = AssetDatabase.LoadAssetAtPath<RenderTexture>(rtPath);
                if (rt == null) { rt = new RenderTexture(1920, 1080, 24) { name = "CameraView" }; AssetDatabase.CreateAsset(rt, rtPath); }
            }
            Transform parent = _station != null ? _station.transform : null;
            var go = NxClips.CreateCameraRig(_dance, ctrl, rt, parent);
            Selection.activeGameObject = go;
            _log.Clear();
            _log.Add("Kamera-Rig erstellt (Ziel → Distance → Camera)." + (ctrl == null ? " Kein Camera.controller im Export-Ordner – erst exportieren oder Controller selbst zuweisen." : ""));
            _log.Add(rt != null ? "Kamera rendert in " + _folder + "/CameraView.renderTexture (für Leinwand/Material)." : "Kamera ist aus, bis eine RenderTexture zugewiesen ist (Export-Ordner fehlt).");
        }

        /// <summary>
        /// Nimmt alle geladenen Dateien als Tanz 1..n auf und übergibt die Clips an „Avatar-Tanz einrichten“
        /// (Editor/NexusAvatarDance.cs). Aufruf per Reflexion, damit dieses Fenster auch in Welt-Projekten ohne Avatars-SDK kompiliert.
        /// </summary>
        void ExportAvatar()
        {
            _log.Clear();
            Type tool = null;
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies()) { tool = asm.GetType("GhostNode.VrcNexus.EditorTools.NexusAvatarDance", false); if (tool != null) break; }
            var build = tool != null ? tool.GetMethod("Build", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static) : null;
            Component desc = null;
            foreach (var c in _avatar.GetComponents<Component>()) if (c != null && c.GetType().Name == "VRCAvatarDescriptor") { desc = c; break; }
            if (build == null) { _log.Add("Werkzeug „Avatar-Tanz einrichten“ fehlt (Editor/NexusAvatarDance.cs) oder das Avatars-SDK ist nicht installiert."); return; }
            if (desc == null) { _log.Add("Am Avatar fehlt der VRC Avatar Descriptor (Animator am Avatar-Wurzelobjekt wählen)."); return; }
            string folder = _folder.Replace('\\', '/').TrimEnd('/') + "/Avatar";
            if (!folder.StartsWith("Assets/", StringComparison.Ordinal) || folder.Contains("..")) { _log.Add("Der Ordner muss mit „Assets/“ beginnen."); return; }
            Directory.CreateDirectory(folder);
            AssetDatabase.Refresh();
            var dances = new List<NxDance> { _dance };
            dances.AddRange(_extra);
            var clips = new List<AnimationClip>();
            try
            {
                for (int i = 0; i < dances.Count; i++)
                {
                    var clip = NxClips.BakeHumanoid(dances[i], _avatar, Opt(), _log);
                    string name = "Tanz_" + (i + 1);
                    clip.name = name;
                    clips.Add(NxExport.SaveClip(clip, folder + "/" + name + ".anim"));
                }
                AssetDatabase.SaveAssets();
                var args = new object[] { desc, clips, _writeDefaults, _avatarMenu, 0.3f, 0.5f, _log };
                bool ok = (bool)build.Invoke(null, args);
                _log.Add(ok ? "Fertig: " + clips.Count + " Tanz/Tänze, Parameter „NexusDance“ = 1.." + clips.Count + " (0 = Stopp)." : "Nicht eingerichtet – siehe Meldungen oben.");
            }
            catch (System.Reflection.TargetInvocationException e) { _log.Add("Fehler: " + (e.InnerException != null ? e.InnerException.Message : e.Message)); }
            catch (Exception e) { _log.Add("Fehler: " + e.Message); }
        }

        void ExportStation()
        {
            string folder = _folder.Replace('\\', '/').TrimEnd('/');
            if (!(folder == "Assets" || folder.StartsWith("Assets/", StringComparison.Ordinal)) || folder.Contains(".."))
            { EditorUtility.DisplayDialog("Tanz-Import", "Der Ordner muss mit „Assets/“ beginnen.", "OK"); return; }
            if (Directory.Exists(folder) && Directory.GetFiles(folder, "*.controller").Length > 0
                && !EditorUtility.DisplayDialog("Tanz-Import", "Im Ordner liegen schon Controller/Clips. Ersetzen? (Verweise bleiben erhalten.)", "Ersetzen", "Abbrechen")) return;
            var list = new List<NxExport.Position> { new NxExport.Position { dance = _dance, avatar = _avatar } };
            foreach (var d in _extra) list.Add(new NxExport.Position { dance = d, avatar = _avatar });
            var set = new NxExport.Settings { writeDefaults = _writeDefaults, dropEyeJaw = _dropEyeJaw, useAvatarRestPose = _restPose, face = _face, faceCurves = _faceCurves, music = _music };
            _log.Clear();
            try { _log.AddRange(NxExport.ExportStation(folder, list, set)); }
            catch (Exception e) { _log.Add("Fehler: " + e.Message); }
        }
    }
}
#endif
