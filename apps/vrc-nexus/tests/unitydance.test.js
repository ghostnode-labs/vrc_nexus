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
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)'/g, "''").replace(/\/\/.*$/, '')).join('\n');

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
};
