// VRC Nexus – Avatar-Tanz einrichten (Unity 2022.3, VRChat SDK 3 Avatars). Eigene Umsetzung.
// Menü: Tools ▸ VRC Nexus ▸ Avatar-Tanz einrichten
// Legt in der Action-Ebene des Avatars eine Ebene „NexusDance“ an: je Tanz-Clip ein State („Tanz <n>“), gesteuert über den
// Avatar-Parameter NexusDance (Int, 0 = Stopp, 1..n = Tanz). Beim Betreten eines Tanzes stellt die VRChat-Tracking-
// Steuerung Kopf, Hände, Finger, Hüfte und Füße auf „Animation“ und blendet die Action-Ebene ein (VRCPlayableLayerControl);
// beim Verlassen (Parameter ≠ Tanz, also auch 0 = Stopp) oder am Clip-Ende geht alles zurück auf „Tracking“ und die Ebene
// wird ausgeblendet. So tanzen auch Kopf und Hände – in VR und am Desktop. VRC Nexus startet den Tanz passend zur Musik,
// indem es /avatar/parameters/NexusDance per OSC setzt. Der Parameter ist netzwerk-synchron (8 Bit), damit andere den Tanz sehen.
// Keine Abhängigkeit außer Unity und dem VRChat-Avatars-SDK; ohne SDK zeigt das Fenster nur einen Hinweis.
#if VRC_SDK_VRCSDK3 && !UDON
#define NX_AVATARS   // nur im Avatar-Projekt (Welt-SDK definiert UDON)
#endif
#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
#if NX_AVATARS
using VRC.SDK3.Avatars.Components;
using VRC.SDK3.Avatars.ScriptableObjects;
using VRC.SDKBase;
#endif

namespace GhostNode.VrcNexus.EditorTools
{
    public class NexusAvatarDance : EditorWindow
    {
        public const string ParamName = "NexusDance";      // Int: 0 = Stopp, 1..n = Tanz n
        public const string LayerName = "NexusDance";
        public const string StateWait = "Warten";
        public const int BudgetBits = 256, ParamBits = 8, MenuMaxControls = 8;
        const string GenFolder = "Assets/GhostNode/Dance/Generated";

        GameObject _avatar;
        readonly List<AnimationClip> _clips = new List<AnimationClip>();
        bool _writeDefaults = false, _addMenu = true;
        float _blendIn = 0.3f, _blendOut = 0.5f;
        readonly List<string> _log = new List<string>();
        Vector2 _scroll;

        [MenuItem("Tools/VRC Nexus/Avatar-Tanz einrichten")]
        public static void Open()
        {
            var w = GetWindow<NexusAvatarDance>("Avatar-Tanz");
            w.minSize = new Vector2(400, 420);
        }

        void OnGUI()
        {
            _scroll = EditorGUILayout.BeginScrollView(_scroll);
            EditorGUILayout.LabelField("VRC Nexus – Avatar-Tanz (Action-Ebene)", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox("Tanz-Clips (Humanoid) in die Action-Ebene des Avatars legen. Gesteuert über den Parameter „" + ParamName
                + "“ (Int: 0 = Stopp, 1..n = Tanz). Kopf, Hände, Finger, Hüfte und Füße folgen dem Tanz; bei Stopp kommt das Tracking immer zurück.", MessageType.None);
#if !NX_AVATARS
            EditorGUILayout.HelpBox("Nur in einem Avatar-Projekt mit dem VRChat-Avatars-SDK (VCC) verfügbar.", MessageType.Warning);
#else
            _avatar = (GameObject)EditorGUILayout.ObjectField("Avatar", _avatar, typeof(GameObject), true);
            var d = _avatar != null ? _avatar.GetComponent<VRCAvatarDescriptor>() : null;
            if (_avatar != null && d == null) EditorGUILayout.HelpBox("Am Objekt fehlt der VRC Avatar Descriptor.", MessageType.Error);

            EditorGUILayout.Space();
            EditorGUILayout.LabelField("Tänze (Index = Wert von " + ParamName + ")", EditorStyles.boldLabel);
            for (int i = 0; i < _clips.Count; i++)
            {
                using (new EditorGUILayout.HorizontalScope())
                {
                    _clips[i] = (AnimationClip)EditorGUILayout.ObjectField("Tanz " + (i + 1), _clips[i], typeof(AnimationClip), false);
                    if (GUILayout.Button("Entfernen", GUILayout.Width(80))) { _clips.RemoveAt(i); GUIUtility.ExitGUI(); }
                }
                if (_clips[i] != null && !_clips[i].humanMotion) EditorGUILayout.HelpBox("„" + _clips[i].name + "“ ist kein Humanoid-Clip – der Körper bewegt sich damit nicht.", MessageType.Warning);
                else if (_clips[i] != null && _clips[i].isLooping) EditorGUILayout.HelpBox("„" + _clips[i].name + "“ läuft in Schleife – das Ende (Tracking zurück) kommt dann nur über Stopp.", MessageType.Info);
            }
            if (GUILayout.Button("Tanz hinzufügen")) _clips.Add(null);
            if (_clips.Count > 255) EditorGUILayout.HelpBox("Höchstens 255 Tänze (Int-Parameter).", MessageType.Error);

            EditorGUILayout.Space();
            _writeDefaults = EditorGUILayout.ToggleLeft("Write Defaults an (wie die übrigen Ebenen des Avatars)", _writeDefaults);
            _blendIn = EditorGUILayout.Slider("Einblenden (s)", _blendIn, 0f, 2f);
            _blendOut = EditorGUILayout.Slider("Ausblenden (s)", _blendOut, 0f, 2f);
            _addMenu = EditorGUILayout.ToggleLeft("Untermenü „Tanz“ im Expressions-Menü anlegen (je Tanz ein Schalter, max. 8)", _addMenu);
            if (d != null) EditorGUILayout.LabelField("Synchron-Budget", UsedBits(d) + " / " + BudgetBits + " Bit (" + ParamName + " braucht " + ParamBits + ", falls neu)");

            bool ok = d != null && _clips.Count > 0 && _clips.Count <= 255 && !_clips.Contains(null);
            using (new EditorGUI.DisabledScope(!ok))
                if (GUILayout.Button("Action-Ebene einrichten", GUILayout.Height(32))) { _log.Clear(); Build(d, _clips, _writeDefaults, _addMenu, _blendIn, _blendOut, _log); }
#endif
            if (_log.Count > 0)
            {
                EditorGUILayout.Space();
                EditorGUILayout.LabelField("Protokoll", EditorStyles.boldLabel);
                foreach (var l in _log) EditorGUILayout.LabelField(l, EditorStyles.wordWrappedLabel);
            }
            EditorGUILayout.HelpBox("VRC Nexus setzt " + ParamName + " per OSC (/avatar/parameters/" + ParamName + ") passend zur Musik. Rechte an Tänzen/Musik beachten.", MessageType.Info);
            EditorGUILayout.EndScrollView();
        }

#if NX_AVATARS
        static int Cost(VRCExpressionParameters.ValueType t) { return t == VRCExpressionParameters.ValueType.Bool ? 1 : 8; }

        public static int UsedBits(VRCAvatarDescriptor d)
        {
            int used = 0;
            if (d.expressionParameters != null && d.expressionParameters.parameters != null)
                foreach (var p in d.expressionParameters.parameters)
                    if (p != null && !string.IsNullOrEmpty(p.name) && p.networkSynced) used += Cost(p.valueType);
            return used;
        }

        static void EnsureFolder(string path)
        {
            if (AssetDatabase.IsValidFolder(path)) return;
            string parent = Path.GetDirectoryName(path).Replace('\\', '/');
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(path));
        }

        /// <summary>Richtet Parameter, Action-Controller und optional das Menü ein (mit Undo). Gibt false zurück, wenn abgebrochen.</summary>
        public static bool Build(VRCAvatarDescriptor d, List<AnimationClip> clips, bool wd, bool addMenu, float blendIn, float blendOut, List<string> log)
        {
            // ---- Budget zuerst prüfen (nichts ändern, wenn es nicht passt)
            VRCExpressionParameters.Parameter existing = null;
            if (d.expressionParameters != null && d.expressionParameters.parameters != null)
                foreach (var p in d.expressionParameters.parameters) if (p != null && p.name == ParamName) existing = p;
            if (existing != null && existing.valueType != VRCExpressionParameters.ValueType.Int)
            { log.Add("Fehler: „" + ParamName + "“ gibt es schon als " + existing.valueType + " – bitte auf Int ändern oder entfernen."); return false; }
            int extra = existing == null ? ParamBits : (existing.networkSynced ? 0 : ParamBits);
            if (UsedBits(d) + extra > BudgetBits)
            { log.Add("Fehler: Synchron-Budget reicht nicht (" + UsedBits(d) + " + " + extra + " > " + BudgetBits + " Bit). Andere synchrone Parameter entfernen."); return false; }

            Undo.IncrementCurrentGroup();
            Undo.SetCurrentGroupName("Avatar-Tanz einrichten");
            int group = Undo.GetCurrentGroup();
            EnsureFolder(GenFolder);

            // ---- Expression-Parameter (synchron, nicht gespeichert, Standard 0)
            var ps = d.expressionParameters;
            if (ps == null)
            {
                ps = ScriptableObject.CreateInstance<VRCExpressionParameters>();
                ps.parameters = new VRCExpressionParameters.Parameter[0];
                AssetDatabase.CreateAsset(ps, AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_Parameters.asset"));
                Undo.RegisterCreatedObjectUndo(ps, "Parameter-Datei");
                Undo.RecordObject(d, "Avatar-Tanz einrichten");
                d.customExpressions = true;
                d.expressionParameters = ps;
            }
            Undo.RecordObject(ps, "Avatar-Tanz einrichten");
            if (existing == null)
            {
                var list = new List<VRCExpressionParameters.Parameter>(ps.parameters ?? new VRCExpressionParameters.Parameter[0]);
                list.Add(new VRCExpressionParameters.Parameter { name = ParamName, valueType = VRCExpressionParameters.ValueType.Int, defaultValue = 0f, saved = false, networkSynced = true });
                ps.parameters = list.ToArray();
                log.Add("Parameter „" + ParamName + "“ (Int, synchron, 8 Bit) angelegt.");
            }
            else
            {
                existing.networkSynced = true; existing.saved = false; existing.defaultValue = 0f;
                log.Add("Parameter „" + ParamName + "“ war schon da – auf synchron, nicht gespeichert, Standard 0 gestellt.");
            }
            EditorUtility.SetDirty(ps);

            // ---- Action-Controller finden oder anlegen
            Undo.RecordObject(d, "Avatar-Tanz einrichten");
            d.customizeAnimationLayers = true;
            var layers = d.baseAnimationLayers;
            int ai = -1;
            if (layers != null) for (int i = 0; i < layers.Length; i++) if (layers[i].type == VRCAvatarDescriptor.AnimLayerType.Action) ai = i;
            if (ai < 0) { log.Add("Fehler: Der Avatar Descriptor hat keine Action-Ebene (Playable Layers zurücksetzen)."); Undo.CollapseUndoOperations(group); return false; }
            var ctrl = !layers[ai].isDefault ? layers[ai].animatorController as AnimatorController : null;
            if (ctrl == null)
            {
                ctrl = AnimatorController.CreateAnimatorControllerAtPath(AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_Action.controller"));
                Undo.RegisterCreatedObjectUndo(ctrl, "Action-Controller");
                layers[ai].isDefault = false;
                layers[ai].isEnabled = true;
                layers[ai].animatorController = ctrl;
                d.baseAnimationLayers = layers;
                log.Add("Neuer Action-Controller: " + AssetDatabase.GetAssetPath(ctrl));
            }
            else log.Add("Vorhandener Action-Controller: " + AssetDatabase.GetAssetPath(ctrl));
            EditorUtility.SetDirty(d);
            Undo.RecordObject(ctrl, "Avatar-Tanz einrichten");
            BuildLayer(ctrl, clips, wd, blendIn, blendOut);
            log.Add("Ebene „" + LayerName + "“ mit " + clips.Count + " Tanz/Tänzen angelegt (" + ParamName + " = 1.." + clips.Count + ", 0 = Stopp).");

            if (addMenu) AddMenu(d, clips, log);
            AssetDatabase.SaveAssets();
            Undo.CollapseUndoOperations(group);
            return true;
        }

        /// <summary>Ebene „NexusDance“ (neu oder ersetzt): Warten → Tanz n (Parameter = n) → Ende n (Parameter ≠ n oder Clip-Ende) → Warten.</summary>
        public static void BuildLayer(AnimatorController ctrl, List<AnimationClip> clips, bool wd, float blendIn, float blendOut)
        {
            bool hasParam = false;
            foreach (var p in ctrl.parameters)
            {
                if (p.name != ParamName) continue;
                hasParam = true;
                if (p.type != AnimatorControllerParameterType.Int) { ctrl.RemoveParameter(p); hasParam = false; }
            }
            if (!hasParam) ctrl.AddParameter(ParamName, AnimatorControllerParameterType.Int);
            for (int i = ctrl.layers.Length - 1; i >= 0; i--) if (ctrl.layers[i].name == LayerName) ctrl.RemoveLayer(i);

            var sm = new AnimatorStateMachine { name = LayerName, hideFlags = HideFlags.HideInHierarchy };
            AssetDatabase.AddObjectToAsset(sm, ctrl);
            var wait = sm.AddState(StateWait, new Vector3(250, 0, 0));
            wait.writeDefaultValues = wd;
            sm.defaultState = wait;
            Tracking(wait, false); // Sicherheit: nach dem Laden immer Tracking

            for (int i = 0; i < clips.Count; i++)
            {
                int n = i + 1;
                var dance = sm.AddState("Tanz " + n, new Vector3(550, 80 * i, 0));
                dance.motion = clips[i]; dance.writeDefaultValues = wd;
                Tracking(dance, true);
                Layer(dance, 1f, blendIn);
                var end = sm.AddState("Ende " + n, new Vector3(850, 80 * i, 0));
                end.writeDefaultValues = wd;
                Tracking(end, false);
                Layer(end, 0f, blendOut);

                var tIn = wait.AddTransition(dance);
                tIn.hasExitTime = false; tIn.duration = blendIn; tIn.hasFixedDuration = true;
                tIn.AddCondition(AnimatorConditionMode.Equals, n, ParamName);
                var tStop = dance.AddTransition(end);           // Stopp (0) oder anderer Tanz
                tStop.hasExitTime = false; tStop.duration = blendOut; tStop.hasFixedDuration = true;
                tStop.AddCondition(AnimatorConditionMode.NotEqual, n, ParamName);
                var tDone = dance.AddTransition(end);           // Clip zu Ende
                tDone.hasExitTime = true; tDone.exitTime = 1f; tDone.duration = blendOut; tDone.hasFixedDuration = true;
                var tBack = end.AddTransition(wait);            // erst zurück, wenn der Parameter wechselt (kein Neustart in Schleife)
                tBack.hasExitTime = false; tBack.duration = 0f; tBack.hasFixedDuration = true;
                tBack.AddCondition(AnimatorConditionMode.NotEqual, n, ParamName);
            }
            ctrl.AddLayer(new AnimatorControllerLayer { name = LayerName, stateMachine = sm, defaultWeight = 1f });
            EditorUtility.SetDirty(ctrl);
        }

        static void Tracking(AnimatorState st, bool animation)
        {
            var t = st.AddStateMachineBehaviour<VRCAnimatorTrackingControl>();
            var on = animation ? VRC_AnimatorTrackingControl.TrackingType.Animation : VRC_AnimatorTrackingControl.TrackingType.Tracking;
            t.trackingHead = on; t.trackingLeftHand = on; t.trackingRightHand = on; t.trackingHip = on;
            t.trackingLeftFoot = on; t.trackingRightFoot = on; t.trackingLeftFingers = on; t.trackingRightFingers = on;
            // Augen und Mund bleiben beim Tanz beim Avatar (Blinzeln, Visemes); beim Zurückgeben werden sie mit zurückgestellt
            t.trackingEyes = animation ? VRC_AnimatorTrackingControl.TrackingType.NoChange : VRC_AnimatorTrackingControl.TrackingType.Tracking;
            t.trackingMouth = animation ? VRC_AnimatorTrackingControl.TrackingType.NoChange : VRC_AnimatorTrackingControl.TrackingType.Tracking;
        }

        static void Layer(AnimatorState st, float goal, float blend)
        {
            var c = st.AddStateMachineBehaviour<VRCPlayableLayerControl>();
            c.layer = VRC_PlayableLayerControl.BlendableLayer.Action;
            c.goalWeight = goal;
            c.blendDuration = blend;
        }

        static void AddMenu(VRCAvatarDescriptor d, List<AnimationClip> clips, List<string> log)
        {
            var root = d.expressionsMenu;
            if (root == null)
            {
                root = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
                root.controls = new List<VRCExpressionsMenu.Control>();
                AssetDatabase.CreateAsset(root, AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_Menu.asset"));
                Undo.RegisterCreatedObjectUndo(root, "Expressions-Menü");
                Undo.RecordObject(d, "Avatar-Tanz einrichten");
                d.customExpressions = true;
                d.expressionsMenu = root;
            }
            if (root.controls == null) root.controls = new List<VRCExpressionsMenu.Control>();
            VRCExpressionsMenu sub = null;
            foreach (var c in root.controls) if (c != null && c.name == "Tanz" && c.type == VRCExpressionsMenu.Control.ControlType.SubMenu) sub = c.subMenu;
            if (sub == null)
            {
                if (root.controls.Count >= MenuMaxControls) { log.Add("Hauptmenü ist voll (" + MenuMaxControls + " Einträge) – Untermenü „Tanz“ nicht angelegt."); return; }
                sub = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
                AssetDatabase.CreateAsset(sub, AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_TanzMenu.asset"));
                Undo.RegisterCreatedObjectUndo(sub, "Tanz-Menü");
                Undo.RecordObject(root, "Avatar-Tanz einrichten");
                root.controls.Add(new VRCExpressionsMenu.Control { name = "Tanz", type = VRCExpressionsMenu.Control.ControlType.SubMenu, subMenu = sub });
                EditorUtility.SetDirty(root);
            }
            Undo.RecordObject(sub, "Avatar-Tanz einrichten");
            sub.controls = new List<VRCExpressionsMenu.Control>();
            int count = Mathf.Min(clips.Count, MenuMaxControls);
            for (int i = 0; i < count; i++)
                sub.controls.Add(new VRCExpressionsMenu.Control
                {
                    name = clips[i].name, type = VRCExpressionsMenu.Control.ControlType.Toggle,
                    parameter = new VRCExpressionsMenu.Control.Parameter { name = ParamName }, value = i + 1
                });
            EditorUtility.SetDirty(sub);
            log.Add("Untermenü „Tanz“: " + count + " Schalter" + (clips.Count > MenuMaxControls ? " (nur die ersten " + MenuMaxControls + "; weitere Tänze über VRC Nexus/OSC)" : "") + ".");
        }
#endif
    }
}
#endif
