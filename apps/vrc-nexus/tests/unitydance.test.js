'use strict';
/* Unity-Werkzeuge für das Tanz-Studio (apps/unity-tools): ohne Unity/.NET nur Text-Prüfungen der C#-Dateien –
 * Dateien vorhanden, keine Platzhalter, Compile-Schalter, Klammern/#if ausgeglichen, Parameter- und State-Namen wie dokumentiert.
 * Eingebunden über tests/backend.test.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const UT = path.join(__dirname, '..', '..', 'unity-tools');
const read = (p) => fs.readFileSync(path.join(UT, p), 'utf8');
/** Kommentare und Text-Literale entfernen (für Struktur-Prüfungen) */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/'(?:[^'\\]|\\.)'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, '')).join('\n');

function basics(file, src) {
    assert.ok(!/\bTODO\b|\bFIXME\b|NotImplementedException|PLACEHOLDER|lorem ipsum/i.test(src), file + ': Platzhalter gefunden');
    const c = code(src);
    assert.strictEqual((c.match(/\{/g) || []).length, (c.match(/\}/g) || []).length, file + ': { } ungleich');
    assert.strictEqual((c.match(/\(/g) || []).length, (c.match(/\)/g) || []).length, file + ': ( ) ungleich');
    assert.strictEqual((src.match(/^\s*#if /gm) || []).length, (src.match(/^\s*#endif/gm) || []).length, file + ': #if/#endif ungleich');
    assert.ok(src.startsWith('//'), file + ': Kopfkommentar fehlt');
}

module.exports = (test) => {
    test('Unity: Avatar-Tanz (Action-Ebene, Parameter NexusDance) – Datei, Schalter, Tracking, Budget, Menü', () => {
        if (!fs.existsSync(UT)) return;   // Windows-Build hat nur den App-Ordner
        const f = 'Editor/NexusAvatarDance.cs';
        const src = read(f);
        basics(f, src);
        assert.ok(src.includes('[MenuItem("Tools/VRC Nexus/Avatar-Tanz einrichten")]'));
        assert.ok(src.includes('#if VRC_SDK_VRCSDK3 && !UDON') && src.includes('#define NX_AVATARS') && src.includes('#if UNITY_EDITOR'));
        assert.ok(src.indexOf('#define NX_AVATARS') < src.indexOf('using '), '#define vor dem ersten using');
        assert.ok(src.includes('public const string ParamName = "NexusDance";'));
        assert.ok(/valueType = VRCExpressionParameters\.ValueType\.Int, defaultValue = 0f, saved = false, networkSynced = true/.test(src), 'Int, synchron, nicht gespeichert');
        assert.ok(src.includes('BudgetBits = 256') && src.includes('ParamBits = 8') && /UsedBits\(d\) \+ extra > BudgetBits/.test(src), 'Budget-Prüfung');
        assert.ok(src.includes('VRCAvatarDescriptor.AnimLayerType.Action'));
        assert.ok(src.includes('AddStateMachineBehaviour<VRCAnimatorTrackingControl>') && src.includes('AddStateMachineBehaviour<VRCPlayableLayerControl>'));
        assert.ok(src.includes('VRC_PlayableLayerControl.BlendableLayer.Action'));
        for (const part of ['trackingHead', 'trackingLeftHand', 'trackingRightHand', 'trackingHip', 'trackingLeftFoot', 'trackingRightFoot', 'trackingLeftFingers', 'trackingRightFingers'])
            assert.ok(src.includes('t.' + part + ' = on;'), part);
        // Stopp gibt immer zurück: Tanz n → Ende n bei Parameter ≠ n (also auch 0) und am Clip-Ende; Ende stellt Tracking zurück
        assert.ok(/AddCondition\(AnimatorConditionMode\.NotEqual, n, ParamName\)/.test(src) && /AddCondition\(AnimatorConditionMode\.Equals, n, ParamName\)/.test(src));
        assert.ok(/Tracking\(end, false\);/.test(src) && /Layer\(end, 0f, blendOut\);/.test(src) && /Tracking\(wait, false\);/.test(src));
        assert.ok(src.includes('tDone.hasExitTime = true; tDone.exitTime = 1f;'));
        assert.ok(src.includes('ControlType.Toggle') && src.includes('value = i + 1') && src.includes('MenuMaxControls = 8'));
        assert.ok(!/NX\/(Lust|Toy|Consent)/.test(src), 'keine 18+-Bausteine');
    });

    test('Unity: Avatar-Tanz über VRCFury (optional per Reflexion) + Sicherung im direkten Modus', () => {
        if (!fs.existsSync(UT)) return;   // Windows-Build hat nur den App-Ordner
        const src = read('Editor/NexusAvatarDance.cs');
        assert.ok(src.includes('GetType("com.vrcfury.api.FuryComponents", false)') && src.includes('"CreateFullController"'), 'öffentliche VRCFury-API per Name');
        assert.ok(!/using\s+(VF|com\.vrcfury)/.test(src), 'keine feste Abhängigkeit auf VRCFury');
        for (const m of ['AddController', 'AddParams', 'AddMenu', 'AddGlobalParam']) assert.ok(src.includes('Call(fc, "' + m + '"'), m);
        assert.ok(src.includes('VRCAvatarDescriptor.AnimLayerType.Action') && src.includes('Call(fc, "AddGlobalParam", ParamName)'));
        assert.ok(src.includes('Als VRCFury-Prefab (empfohlen, ändert den Avatar nicht)') && src.includes('VRCFury über die VCC installieren'));
        assert.ok(src.includes('PrefabUtility.SaveAsPrefabAssetAndConnect'));
        assert.ok(/Backup\(d\.expressionParameters, log\);/.test(src) && /Backup\(d\.expressionsMenu, log\);/.test(src) && src.includes('AssetDatabase.CopyAsset'), 'Sicherung vor direkter Änderung');
        assert.ok(src.indexOf('Backup(d.expressionParameters') < src.indexOf('Undo.RecordObject(ps, "Avatar-Tanz einrichten")'), 'Sicherung vor der Änderung');
    });

    test('Unity: Tanz-Import + Station – Dateien, Menü, Austausch-Feldnamen, Clip-Einstellungen, Udon-Regeln', () => {
        if (!fs.existsSync(UT)) return;   // Windows-Build hat nur den App-Ordner
        const files = ['Dance/Editor/NexusDanceData.cs', 'Dance/Editor/NexusDanceClips.cs', 'Dance/Editor/NexusDanceExport.cs', 'Dance/Editor/NexusDanceWindow.cs', 'Dance/NexusDanceStation.cs', 'Dance/NexusDanceSeat.cs'];
        const src = {};
        for (const f of files) { src[f] = read(f); basics(f, src[f]); }
        for (const f of files.filter((x) => x.includes('/Editor/'))) assert.ok(src[f].includes('#if UNITY_EDITOR'), f + ': nur im Editor');
        const data = src['Dance/Editor/NexusDanceData.cs'];
        // Feldnamen des Austausch-Formats (*.nexusdance.json, Version 1)
        const fields = ['format', 'version', 'app', 'fps', 'frames', 'duration', 'source', 'model', 'camera', 'prop', 'credits', 'motion', 'music', 'stage', 'note',
            'skeleton', 'height', 'bones', 'name', 'parent', 'rest', 'hips_pos', 'rot', 'morphs', 'target', 'values', 'target_pos', 'target_rot', 'distance', 'fov',
            'pos', 'options', 'write_defaults', 'drop_eye_jaw', 'no_gesture_control'];
        for (const k of fields) assert.ok(data.includes('"' + k + '"'), 'Feld ' + k + ' wird nicht gelesen');
        assert.ok(data.includes('!= "nexusdance"') && data.includes('d.version != 1'), 'Format/Version geprüft');
        assert.ok(data.includes('50L * 1024 * 1024') && data.includes('20L * 1024 * 1024'), '50-MB-Grenze, Warnung ab 20 MB');
        assert.ok(/Mathf\.Clamp01\(v\[i\]\)/.test(data), 'Morphs auf 0..1 begrenzt');
        assert.ok(!/JsonUtility|Newtonsoft|SimpleJSON|MiniJSON/.test(code(data)), 'eigener JSON-Leser, keine Bibliothek');
        // optionale Zusatzfelder (nicht im Grundformat) haben Standardwerte
        assert.ok(/Num\(sk, "height_m", 1\.6\)/.test(data) && /Num\(sk, "eye_height_m", 0\.93 \* d\.refHeightM\)/.test(data));
        const clips = src['Dance/Editor/NexusDanceClips.cs'];
        assert.ok(clips.includes('new HumanPoseHandler(anim.avatar, root)') && clips.includes('handler.GetHumanPose(ref pose)') && clips.includes('HumanTrait.MuscleName[m]'));
        for (const a of ['RootT.x', 'RootT.y', 'RootT.z', 'RootQ.x', 'RootQ.y', 'RootQ.z', 'RootQ.w']) assert.ok(clips.includes('"' + a + '"'), a);
        assert.ok(clips.includes('s.loopTime = false;') && clips.includes('s.loopBlendOrientation = true;') && clips.includes('s.loopBlendPositionY = true;') && clips.includes('s.loopBlendPositionXZ = true;'));
        assert.ok(clips.includes('"blendShape." + target') && clips.includes('* 100f'), 'Blendshapes 0–100');
        assert.ok(clips.includes('CamTarget = "Target", CamDistance = "Target/Distance", CamCamera = "Target/Distance/Camera"') && clips.includes('Quaternion.Euler(0f, 180f, 0f)') && clips.includes('z[i] = -d.camDist[i]') && clips.includes('"field of view"'));
        assert.ok(/finally[\s\S]*localRotation = snapRot\[i\]/.test(clips), 'Original-Pose wird wiederhergestellt');
        assert.ok(!/MMD4Mecanim\s*\./.test(clips), 'kein MMD4Mecanim');
        const exp = src['Dance/Editor/NexusDanceExport.cs'];
        for (const st of ['StateMotion = "Motion"', 'StateCamera = "Camera Motion"', 'StateProp = "Prop Motion"', 'StateIdle = "Idle"']) assert.ok(exp.includes(st), st);
        for (const f of ['"/Motion_" + n + ".anim"', '"/Station_" + n + ".controller"', '"/Camera.anim"', '"/Camera.controller"', '"/credits.txt"', '"/TrackingReset.controller"']) assert.ok(exp.includes(f), f);
        assert.ok(exp.includes('VRCAnimatorTrackingControl') && !/VRCPlayableLayerControl/.test(exp), 'Tracking ja, keine Gesture-/Layer-Steuerung in der Station');
        assert.ok(src['Dance/Editor/NexusDanceWindow.cs'].includes('[MenuItem("Tools/VRC Nexus/Tanz-Import")]'));
        assert.ok(src['Dance/Editor/NexusDanceWindow.cs'].includes('GhostNode.VrcNexus.EditorTools.NexusAvatarDance'), 'Avatar-Tanz-Ausgabe nutzt dasselbe Werkzeug');
        // Station: Udon-Regeln + Kernfunktionen
        const st = src['Dance/NexusDanceStation.cs'];
        for (const f of ['Dance/NexusDanceStation.cs', 'Dance/NexusDanceSeat.cs']) {
            const c = code(src[f]);
            assert.ok(!src[f].includes('#if'), f + ': kein Compile-Schalter (UDONSHARP wird nicht gesetzt)');
            for (const [re, what] of [[/=>/, 'Lambda'], [/\bList\s*</, 'List<T>'], [/\btry\b|\bcatch\b/, 'Ausnahmen'], [/\w<\w+>\s*\(/, 'Generics'], [/\$"/, 'interpolierte Strings'], [/\bstatic\s+\w+\s+\w+\s*;/, 'statische Felder']])
                assert.ok(!re.test(c), f + ': ' + what);
        }
        assert.ok(st.includes('Networking.GetServerTimeInMilliseconds()') && st.includes('[UdonSynced] private int _syncStartMs;') && st.includes('RequestSerialization()'));
        assert.ok(st.includes('public float catchUpTolerance = 0.5f;') && st.includes('SetAvatarEyeHeightByMeters(normEyeHeight)') && st.includes('SetAvatarEyeHeightByMeters(_savedEye)'));
        for (const m of ['public void DanceStart()', 'public void DanceStop()', 'public void ReturnControl()', 'public void ToggleNpc()']) assert.ok(st.includes(m), m);
        assert.ok(/_SeatExited[\s\S]*_RestoreEye\(\);\s*_UseReset\(\);/.test(st), 'beim Verlassen: Höhe + Tracking zurück');
        assert.ok(src['Dance/NexusDanceSeat.cs'].includes('public override void OnStationExited(VRCPlayerApi player)'));
        const pack = fs.readFileSync(path.join(UT, 'tools', 'pack-unitypackage.js'), 'utf8');
        for (const f of files) assert.ok(pack.includes("src: '" + f + "'"), f + ' fehlt im Paket');
        assert.ok(fs.existsSync(path.join(UT, '..', '..', 'docs', 'unity-tanz-import.md')));
    });
};
