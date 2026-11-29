// GhostNode – Nexus-Werkzeuge 2.0 (Unity 2022.3, VRChat Avatars SDK 3 oder Worlds SDK).
// Menü „Tools ▸ GhostNode ▸ Nexus-Werkzeuge“: ein Fenster mit drei Reitern.
//  - Prüfliste: SDK, Unity-Version, Parameter-Budget, doppelte Namen, VIP-Tafel/Info-Schild – mit klaren deutschen Hinweisen
//  - Avatar:   legt die Parameter an, die VRC Nexus tatsächlich per OSC sendet (Puls), mit Budget-Prüfung und Undo,
//              optional ein kleines Untermenü im Expressions-Menü
//  - Welt:     fügt die VIP-Tafel (falls Paket vorhanden) und ein „Nexus Info“-Schild (nur Text) per Klick vor der Szenenansicht ein
// Bewusst NICHT enthalten: alles aus dem 🔞-Bereich (die zugehörigen Parameter und Bausteine gibt es nur dort).
// Eigene Umsetzung, keine Abhängigkeiten außer Unity und dem VRChat-SDK; kompiliert in jedem Projekt (SDK-Teile hinter Schaltern).
#if VRC_SDK_VRCSDK3 && !UDON
#define NX_AVATARS   // Avatar-Projekt (das Welt-SDK definiert UDON)
#endif
#if VRC_SDK_VRCSDK3 && UDON
#define NX_WORLD
#endif
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEngine;
#if NX_AVATARS
using VRC.SDK3.Avatars.Components;
using VRC.SDK3.Avatars.ScriptableObjects;
#endif
#if NX_WORLD
using VRC.SDKBase;
#endif

namespace GhostNode.Nexus.EditorTools
{
    public class NexusToolsWindow : EditorWindow
    {
        const string Folder = "Assets/GhostNode/NexusTools";
        const string GenFolder = Folder + "/Generated";
        const string SignPrefabPath = Folder + "/NexusInfoSign.prefab";
        const string SignName = "Nexus Info";
        const int BudgetBits = 256;               // VRChat: 256 Bit für synchrone Parameter je Avatar
        const int MenuMaxControls = 8;            // VRChat: höchstens 8 Einträge je Menü
        const string VipBuilderType = "GhostNode.VipBoard.EditorTools.NexusVipBoardBuilder";

        /// <summary>Parameter, die VRC Nexus (Puls-Funktion, backend/heart.js) per OSC an den Avatar sendet. Keine 🔞-Parameter.</summary>
        public struct NxParam
        {
            public string Name, Label, Help, Kind;   // Kind: "int" | "float" | "bool"
            public NxParam(string n, string kind, string label, string help) { Name = n; Kind = kind; Label = label; Help = help; }
            public int Bits { get { return Kind == "bool" ? 1 : 8; } }
        }

        public static readonly NxParam[] NxParams =
        {
            new NxParam("HR", "int", "HR (Int)", "Puls in Schlägen pro Minute (0 = kein Signal)"),
            new NxParam("HRPercent", "float", "HRPercent (Float)", "Puls 0–1 zwischen deinem eingestellten Minimum und Maximum"),
            new NxParam("isHRActive", "bool", "isHRActive (Bool)", "Es kommt gerade ein Pulswert an"),
            new NxParam("isHRConnected", "bool", "isHRConnected (Bool)", "Pulsquelle ist verbunden"),
            new NxParam("onesHR", "int", "onesHR (Int)", "Einerstelle des Pulses (für Ziffernanzeigen)"),
            new NxParam("tensHR", "int", "tensHR (Int)", "Zehnerstelle des Pulses"),
            new NxParam("hundredsHR", "int", "hundredsHR (Int)", "Hunderterstelle des Pulses"),
        };
        /// <summary>Eigener Schalter für das optionale Untermenü (VRC Nexus liest ihn nicht – er steuert nur DEINE Anzeige).</summary>
        public const string MenuToggleParam = "NX/HRAnzeige";

        enum Tab { Pruefliste, Avatar, Welt }
        Tab tab;
        Vector2 scroll;
        GameObject avatarRoot;
        readonly Dictionary<string, bool> want = new Dictionary<string, bool>();
        readonly Dictionary<string, bool> synced = new Dictionary<string, bool>();
        bool addMenu;
        string signText = "Dieser Raum unterstützt VRC Nexus.\nPuls, Status und Chatbox – mehr auf ghostnode-labs.dev";

        [MenuItem("Tools/GhostNode/Nexus-Werkzeuge", false, 1)]
        public static void Open()
        {
            var w = GetWindow<NexusToolsWindow>("Nexus-Werkzeuge");
            w.minSize = new Vector2(440, 520);
        }

        void OnEnable()
        {
            foreach (var p in NxParams)
            {
                if (!want.ContainsKey(p.Name)) want[p.Name] = p.Name == "HR" || p.Name == "isHRActive";
                if (!synced.ContainsKey(p.Name)) synced[p.Name] = false;
            }
            if (Selection.activeGameObject) avatarRoot = AvatarOf(Selection.activeGameObject);
        }

        void OnSelectionChange()
        {
            var a = Selection.activeGameObject ? AvatarOf(Selection.activeGameObject) : null;
            if (a && a != avatarRoot) { avatarRoot = a; Repaint(); }
        }

        static GameObject AvatarOf(GameObject go)
        {
#if NX_AVATARS
            var d = go ? go.GetComponentInParent<VRCAvatarDescriptor>() : null;
            return d ? d.gameObject : null;
#else
            return null;
#endif
        }

        void OnGUI()
        {
            tab = (Tab)GUILayout.Toolbar((int)tab, new[] { "Prüfliste", "Avatar", "Welt" }, GUILayout.Height(28));
            scroll = EditorGUILayout.BeginScrollView(scroll);
            switch (tab)
            {
                case Tab.Pruefliste: DrawChecklist(); break;
                case Tab.Avatar: DrawAvatar(); break;
                default: DrawWorld(); break;
            }
            EditorGUILayout.EndScrollView();
        }

        // ------------------------------------------------------------------ Prüfliste

        public enum Level { Ok, Info, Warn, Error }
        public struct Item { public Level Level; public string Text; public Item(Level l, string t) { Level = l; Text = t; } }

        void DrawChecklist()
        {
            EditorGUILayout.LabelField("Prüfliste", EditorStyles.boldLabel);
            var items = BuildChecklist(avatarRoot);
            foreach (var it in items)
            {
                var type = it.Level == Level.Error ? MessageType.Error : it.Level == Level.Warn ? MessageType.Warning : it.Level == Level.Info ? MessageType.Info : MessageType.None;
                EditorGUILayout.HelpBox((it.Level == Level.Ok ? "✔ " : "") + it.Text, type);
            }
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("Die Prüfung ändert nichts an deinem Projekt.", EditorStyles.miniLabel);
        }

        /// <summary>Alle Prüfungen als Liste (ohne Oberfläche, damit sie sich leicht erweitern lässt).</summary>
        public static List<Item> BuildChecklist(GameObject avatar)
        {
            var r = new List<Item>();
            var ver = Application.unityVersion;
            r.Add(ver.StartsWith("2022.3")
                ? new Item(Level.Ok, "Unity " + ver + " – passt zum VRChat-SDK.")
                : new Item(Level.Warn, "Unity " + ver + ": VRChat verlangt Unity 2022.3.x. Mit anderen Versionen kann das SDK nicht hochladen."));
#if NX_AVATARS
            r.Add(new Item(Level.Ok, "VRChat Avatars SDK 3 gefunden – Avatar-Werkzeuge verfügbar."));
            AvatarChecks(avatar, r);
#elif NX_WORLD
            r.Add(new Item(Level.Ok, "VRChat Worlds SDK gefunden – Welt-Werkzeuge verfügbar."));
            WorldChecks(r);
#else
            r.Add(new Item(Level.Error, "Kein VRChat SDK gefunden. Installiere über den VRChat Creator Companion entweder das Avatars SDK oder das Worlds SDK in dieses Projekt."));
#endif
            return r;
        }

#if NX_AVATARS
        static void AvatarChecks(GameObject avatar, List<Item> r)
        {
            var d = avatar ? avatar.GetComponent<VRCAvatarDescriptor>() : null;
            if (!d) { r.Add(new Item(Level.Info, "Wähle in der Szene einen Avatar mit „VRC Avatar Descriptor“ aus, dann prüfe ich ihn.")); return; }
            var ps = d.expressionParameters;
            if (!ps || ps.parameters == null) { r.Add(new Item(Level.Warn, "Dem Avatar ist keine Expression-Parameter-Datei zugewiesen. Beim Anlegen erzeuge ich eine neue unter " + GenFolder + ".")); return; }
            var list = ps.parameters.Where(p => p != null && !string.IsNullOrEmpty(p.name)).ToList();
            int used = list.Where(p => p.networkSynced).Sum(p => CostOf(p.valueType));
            if (used > BudgetBits) r.Add(new Item(Level.Error, "Parameter-Budget überschritten: " + used + " von " + BudgetBits + " Bit. VRChat lässt den Upload so nicht zu – entferne synchrone Parameter."));
            else if (used > BudgetBits - 16) r.Add(new Item(Level.Warn, "Parameter-Budget fast voll: " + used + " von " + BudgetBits + " Bit."));
            else r.Add(new Item(Level.Ok, "Parameter-Budget: " + used + " von " + BudgetBits + " Bit belegt."));
            var dups = list.GroupBy(p => p.name).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
            if (dups.Count > 0) r.Add(new Item(Level.Error, "Doppelte Parameter-Namen: " + string.Join(", ", dups) + ". Jeder Name darf nur einmal vorkommen."));
            else r.Add(new Item(Level.Ok, "Keine doppelten Parameter-Namen."));
            foreach (var n in NxParams)
            {
                var ex = list.FirstOrDefault(p => p.name == n.Name);
                if (ex == null) continue;
                if (KindOf(ex.valueType) != n.Kind) r.Add(new Item(Level.Warn, "„" + n.Name + "“ ist als " + ex.valueType + " angelegt, VRC Nexus sendet " + n.Kind + ". Typ ändern, sonst kommt der Wert falsch an."));
                else r.Add(new Item(Level.Ok, "„" + n.Name + "“ ist vorhanden (" + (ex.networkSynced ? "synchron" : "lokal") + ")."));
            }
            if (d.customExpressions && !d.expressionsMenu) r.Add(new Item(Level.Info, "Eigene Expressions sind an, aber es ist kein Expressions-Menü zugewiesen."));
        }

        static int CostOf(VRCExpressionParameters.ValueType t) { return t == VRCExpressionParameters.ValueType.Bool ? 1 : 8; }
        static string KindOf(VRCExpressionParameters.ValueType t) { return t == VRCExpressionParameters.ValueType.Bool ? "bool" : t == VRCExpressionParameters.ValueType.Int ? "int" : "float"; }
        static VRCExpressionParameters.ValueType TypeOf(string kind) { return kind == "bool" ? VRCExpressionParameters.ValueType.Bool : kind == "int" ? VRCExpressionParameters.ValueType.Int : VRCExpressionParameters.ValueType.Float; }
#endif

#if NX_WORLD
        static void WorldChecks(List<Item> r)
        {
            var scene = UnityEngine.Object.FindObjectsOfType<VRC_SceneDescriptor>();
            if (scene.Length == 0) r.Add(new Item(Level.Warn, "In der offenen Szene gibt es keinen „VRCWorld“ (VRC Scene Descriptor). Ohne ihn lässt sich die Welt nicht hochladen."));
            else if (scene.Length > 1) r.Add(new Item(Level.Error, "Mehr als ein VRC Scene Descriptor in der Szene – nur einer ist erlaubt."));
            else r.Add(new Item(Level.Ok, "VRC Scene Descriptor vorhanden."));
            r.Add(FindVipBuilder() != null
                ? new Item(Level.Ok, "VIP-Tafel-Paket ist im Projekt – Einfügen per Klick möglich.")
                : new Item(Level.Info, "Das VIP-Tafel-Paket ist nicht im Projekt. Es ist Teil von GhostNode-VIP-Board.unitypackage."));
            int signs = CountSigns();
            if (signs > 1) r.Add(new Item(Level.Warn, signs + " „" + SignName + "“-Schilder in der Szene – meist reicht eines."));
            else r.Add(new Item(Level.Ok, signs == 1 ? "Ein „" + SignName + "“-Schild in der Szene." : "Noch kein „" + SignName + "“-Schild in der Szene (optional)."));
        }
#endif

        // ------------------------------------------------------------------ Avatar

        void DrawAvatar()
        {
            EditorGUILayout.LabelField("Avatar – Nexus-Parameter", EditorStyles.boldLabel);
#if !NX_AVATARS
            EditorGUILayout.HelpBox("Das VRChat Avatars SDK 3 ist in diesem Projekt nicht installiert (oder es ist ein Welt-Projekt). Die Avatar-Werkzeuge sind hier abgeschaltet.", MessageType.Info);
#else
            avatarRoot = (GameObject)EditorGUILayout.ObjectField("Avatar", avatarRoot, typeof(GameObject), true);
            var d = avatarRoot ? avatarRoot.GetComponent<VRCAvatarDescriptor>() : null;
            if (!d) { EditorGUILayout.HelpBox("Avatar mit „VRC Avatar Descriptor“ in der Szene auswählen.", MessageType.Info); return; }

            var existing = new Dictionary<string, VRCExpressionParameters.Parameter>();
            int used = 0;
            if (d.expressionParameters && d.expressionParameters.parameters != null)
                foreach (var p in d.expressionParameters.parameters.Where(p => p != null && !string.IsNullOrEmpty(p.name)))
                {
                    if (!existing.ContainsKey(p.name)) existing[p.name] = p;
                    if (p.networkSynced) used += CostOf(p.valueType);
                }

            EditorGUILayout.HelpBox("Das sind die Parameter, die VRC Nexus für den Puls wirklich per OSC sendet. Lokale Parameter kosten kein Budget – die anderen sehen dann aber nichts davon.", MessageType.None);
            int extra = 0;
            foreach (var p in NxParams)
            {
                bool ex = existing.ContainsKey(p.Name);
                using (new EditorGUILayout.HorizontalScope())
                using (new EditorGUI.DisabledScope(ex))
                {
                    want[p.Name] = EditorGUILayout.ToggleLeft(new GUIContent(p.Label + (ex ? "  ✔ vorhanden" : ""), p.Help), want[p.Name] && !ex, GUILayout.Width(250));
                    synced[p.Name] = EditorGUILayout.ToggleLeft("synchron (" + p.Bits + " Bit)", synced[p.Name], GUILayout.Width(130));
                }
                if (!ex && want[p.Name] && synced[p.Name]) extra += p.Bits;
            }
            addMenu = EditorGUILayout.ToggleLeft(new GUIContent("Untermenü „Nexus“ im Expressions-Menü (Schalter „" + MenuToggleParam + "“, 1 Bit)", "Ein Ein/Aus-Schalter für deine eigene Pulsanzeige. VRC Nexus liest ihn nicht."), addMenu);
            if (addMenu && !existing.ContainsKey(MenuToggleParam)) extra += 1;

            var total = used + extra;
            var rect = GUILayoutUtility.GetRect(18, 22, "TextField");
            EditorGUI.ProgressBar(rect, Mathf.Clamp01(total / (float)BudgetBits), "Budget nach dem Anlegen: " + total + " / " + BudgetBits + " Bit");
            bool over = total > BudgetBits;
            if (over) EditorGUILayout.HelpBox("Zu wenig Budget (" + total + " von " + BudgetBits + " Bit). Mach Parameter lokal oder wähle weniger aus.", MessageType.Error);

            EditorGUILayout.Space();
            using (new EditorGUI.DisabledScope(over))
                if (GUILayout.Button("Parameter anlegen", GUILayout.Height(30))) ApplyAvatar(d);
            EditorGUILayout.LabelField("Rückgängig machen: Strg+Z.", EditorStyles.miniLabel);
#endif
        }

#if NX_AVATARS
        void ApplyAvatar(VRCAvatarDescriptor d)
        {
            Undo.IncrementCurrentGroup();
            Undo.SetCurrentGroupName("Nexus-Parameter einfügen");
            int group = Undo.GetCurrentGroup();

            var ps = d.expressionParameters;
            if (!ps)
            {
                EnsureFolder(GenFolder);
                ps = ScriptableObject.CreateInstance<VRCExpressionParameters>();
                ps.parameters = new VRCExpressionParameters.Parameter[0];
                AssetDatabase.CreateAsset(ps, AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_Parameters.asset"));
                Undo.RegisterCreatedObjectUndo(ps, "Parameter-Datei");
                Undo.RecordObject(d, "Nexus-Parameter einfügen");
                d.customExpressions = true;
                d.expressionParameters = ps;
            }
            Undo.RecordObject(ps, "Nexus-Parameter einfügen");
            var list = (ps.parameters ?? new VRCExpressionParameters.Parameter[0]).ToList();
            int added = 0;
            foreach (var p in NxParams)
            {
                if (!want[p.Name] || list.Any(x => x != null && x.name == p.Name)) continue;
                list.Add(new VRCExpressionParameters.Parameter { name = p.Name, valueType = TypeOf(p.Kind), defaultValue = 0f, saved = false, networkSynced = synced[p.Name] });
                added++;
            }
            if (addMenu)
            {
                if (!list.Any(x => x != null && x.name == MenuToggleParam))
                {
                    list.Add(new VRCExpressionParameters.Parameter { name = MenuToggleParam, valueType = VRCExpressionParameters.ValueType.Bool, defaultValue = 1f, saved = true, networkSynced = true });
                    added++;
                }
                AddMenu(d);
            }
            ps.parameters = list.ToArray();
            EditorUtility.SetDirty(ps);
            AssetDatabase.SaveAssets();
            Undo.CollapseUndoOperations(group);
            Debug.Log("[Nexus-Werkzeuge] " + added + " Parameter angelegt.");
        }

        void AddMenu(VRCAvatarDescriptor d)
        {
            EnsureFolder(GenFolder);
            var root = d.expressionsMenu;
            if (!root)
            {
                root = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
                root.controls = new List<VRCExpressionsMenu.Control>();
                AssetDatabase.CreateAsset(root, AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_Menu.asset"));
                Undo.RegisterCreatedObjectUndo(root, "Expressions-Menü");
                Undo.RecordObject(d, "Nexus-Menü");
                d.customExpressions = true;
                d.expressionsMenu = root;
            }
            if (root.controls == null) root.controls = new List<VRCExpressionsMenu.Control>();
            if (root.controls.Any(c => c != null && c.name == "Nexus")) { Debug.Log("[Nexus-Werkzeuge] Das Untermenü „Nexus“ gibt es schon."); return; }
            if (root.controls.Count >= MenuMaxControls) { Debug.LogWarning("[Nexus-Werkzeuge] Das Hauptmenü hat schon " + MenuMaxControls + " Einträge – Untermenü nicht angelegt."); return; }

            var sub = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
            sub.controls = new List<VRCExpressionsMenu.Control>
            {
                new VRCExpressionsMenu.Control
                {
                    name = "Pulsanzeige", type = VRCExpressionsMenu.Control.ControlType.Toggle,
                    parameter = new VRCExpressionsMenu.Control.Parameter { name = MenuToggleParam }, value = 1f
                }
            };
            AssetDatabase.CreateAsset(sub, AssetDatabase.GenerateUniqueAssetPath(GenFolder + "/" + d.gameObject.name + "_NexusMenu.asset"));
            Undo.RegisterCreatedObjectUndo(sub, "Nexus-Untermenü");
            Undo.RecordObject(root, "Nexus-Menü");
            root.controls.Add(new VRCExpressionsMenu.Control { name = "Nexus", type = VRCExpressionsMenu.Control.ControlType.SubMenu, subMenu = sub });
            EditorUtility.SetDirty(root);
        }
#endif

        // ------------------------------------------------------------------ Welt

        void DrawWorld()
        {
            EditorGUILayout.LabelField("Welt – Bausteine einfügen", EditorStyles.boldLabel);
#if !NX_WORLD
            EditorGUILayout.HelpBox("Das VRChat Worlds SDK ist in diesem Projekt nicht installiert (oder es ist ein Avatar-Projekt). Die Welt-Werkzeuge sind hier abgeschaltet.", MessageType.Info);
#else
            EditorGUILayout.HelpBox("Alles wird vor der Kamera der Szenenansicht eingefügt und lässt sich mit Strg+Z zurücknehmen.", MessageType.None);
            EditorGUILayout.Space();
            EditorGUILayout.LabelField("VIP-Tafel", EditorStyles.boldLabel);
            using (new EditorGUI.DisabledScope(FindVipBuilder() == null))
                if (GUILayout.Button("VIP-Tafel einfügen", GUILayout.Height(28))) InsertVipBoard();
            if (FindVipBuilder() == null) EditorGUILayout.HelpBox("Das Paket GhostNode-VIP-Board ist nicht (vollständig) importiert.", MessageType.Info);

            EditorGUILayout.Space();
            EditorGUILayout.LabelField("Nexus-Info-Schild (nur Text)", EditorStyles.boldLabel);
            signText = EditorGUILayout.TextArea(signText, GUILayout.Height(54));
            if (GUILayout.Button("Info-Schild einfügen", GUILayout.Height(28))) InsertSign(signText);
            EditorGUILayout.LabelField("Der Text lässt sich danach am Objekt „Text“ (Komponente TextMesh) ändern.", EditorStyles.miniLabel);
#endif
        }

        static MethodInfo FindVipBuilder()
        {
            foreach (var a in AppDomain.CurrentDomain.GetAssemblies())
            {
                var t = a.GetType(VipBuilderType, false);
                if (t != null) return t.GetMethod("PlaceInScene", BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public);
            }
            return null;
        }

        static void InsertVipBoard()
        {
            // Das Builder-Skript gehört zum VIP-Tafel-Paket (braucht UdonSharp) – darum nur per Reflection, ohne feste Abhängigkeit.
            var m = FindVipBuilder();
            if (m == null) { EditorUtility.DisplayDialog("VIP-Tafel", "Das VIP-Tafel-Paket wurde nicht gefunden.", "OK"); return; }
            m.Invoke(null, null);
        }

        static int CountSigns()
        {
            return UnityEngine.Object.FindObjectsOfType<Transform>().Count(t => t.name == SignName && t.parent == null);
        }

        public static void InsertSign(string text)
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(SignPrefabPath);
            if (!prefab) prefab = BuildSignPrefab(text);
            if (!prefab) return;
            var go = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
            var tm = go.GetComponentInChildren<TextMesh>();
            if (tm && tm.text != text) { Undo.RecordObject(tm, "Nexus-Info-Text"); tm.text = text; }   // der Text im Fenster gilt für diese Instanz
            Place(go);
            Undo.RegisterCreatedObjectUndo(go, "Nexus-Info-Schild einfügen");
            Selection.activeGameObject = go;
        }

        /// <summary>Position ca. 3 m vor der Szenenansicht, Vorderseite zur Kamera.</summary>
        static void Place(GameObject go)
        {
            var view = SceneView.lastActiveSceneView;
            if (view == null || view.camera == null) return;
            var cam = view.camera.transform;
            var fwd = Vector3.ProjectOnPlane(cam.forward, Vector3.up);
            if (fwd.sqrMagnitude < 0.0001f) fwd = Vector3.forward;
            fwd.Normalize();
            go.transform.position = cam.position + fwd * 3f;
            go.transform.rotation = Quaternion.LookRotation(fwd, Vector3.up);   // TextMesh ist von der -Z-Seite lesbar → Blick entlang +Z
        }

        static GameObject BuildSignPrefab(string text)
        {
            EnsureFolder(GenFolder);
            var root = new GameObject(SignName);
            try
            {
                var board = GameObject.CreatePrimitive(PrimitiveType.Cube);
                board.name = "Tafel";
                board.transform.SetParent(root.transform, false);
                board.transform.localScale = new Vector3(2.4f, 1.2f, 0.05f);
                board.transform.localPosition = new Vector3(0f, 1.5f, 0.03f);
                var mat = new Material(Shader.Find("Standard")) { color = new Color(0.04f, 0.06f, 0.1f) };
                AssetDatabase.CreateAsset(mat, GenFolder + "/NexusInfoSign_Tafel.mat");
                board.GetComponent<Renderer>().sharedMaterial = mat;

                var label = new GameObject("Text");
                label.transform.SetParent(root.transform, false);
                label.transform.localPosition = new Vector3(0f, 1.5f, 0f);
                var tm = label.AddComponent<TextMesh>();
                tm.text = text; tm.anchor = TextAnchor.MiddleCenter; tm.alignment = TextAlignment.Center;
                tm.fontSize = 80; tm.characterSize = 0.02f; tm.color = new Color(0.35f, 0.85f, 0.92f);
                var font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
                if (!font) font = Resources.GetBuiltinResource<Font>("Arial.ttf");
                if (font) { tm.font = font; label.GetComponent<MeshRenderer>().sharedMaterial = font.material; }
                AssetDatabase.SaveAssets();
                var prefab = PrefabUtility.SaveAsPrefabAsset(root, SignPrefabPath);
                AssetDatabase.Refresh();
                return prefab;
            }
            finally { UnityEngine.Object.DestroyImmediate(root); }
        }

        static void EnsureFolder(string path)
        {
            if (AssetDatabase.IsValidFolder(path)) return;
            var parent = System.IO.Path.GetDirectoryName(path).Replace('\\', '/');
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, System.IO.Path.GetFileName(path));
        }
    }
}
#endif
