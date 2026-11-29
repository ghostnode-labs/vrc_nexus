'use strict';
/* 9.3: Zonen-Modell für SPS/OGB/TPS – nur Mock-Werte, kein VRChat */
const assert = require('assert');
const { split, ZoneModel } = require('../backend/spszone');
const H = require('../backend/haptics');
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;

module.exports = test => {
    test('9.3: SPS-Zonen – Namen, neue Tiefe (Abstand/Länge), alte Root/Tip-Länge, Close, TPS nur ohne SPS, Hilfswerte keine Berührung', () => {
        assert.deepStrictEqual(split('OGB/Socket/Vag/DepthOthers_PointSeparation'), { sys: 'sps', kind: 'sockets', id: 'Vag', contact: 'DepthOthers_PointSeparation', advanced: true });
        assert.strictEqual(split('VFH/Zone/Orf/Mouth/PenOthers').sys, 'vfh');
        assert.strictEqual(split('OGB/Pen/Dick/PenSelf').sys, 'ogb');
        assert.strictEqual(split('TPS_Internal/Touch/x/y'), null, 'TPS kennt keine Touch-Zonen');
        assert.strictEqual(split('OGB/Enabled'), null);
        assert.strictEqual(split('Foo/Plug/x/y'), null);
        // neues SPS, Plug: Länge = LengthMult1 × LengthMult2, Tiefe = 1 − Abstand/Länge
        let m = new ZoneModel();
        for (const [k, v] of [['LengthMult1', 0.5], ['LengthMult2', 0.4], ['DepthOthers', 0.8], ['DepthOthers_PointSeparation', 0.05]]) m.feed('OGB/Plug/Dick/' + k, v);
        let z = m.list()[0];
        assert.ok(near(z.values().penothers, 0.75), 'Plug-Tiefe: 1 − 0.05/0.2');
        m.feed('OGB/Plug/Dick/DepthOthers', 0);
        assert.strictEqual(z.values().penothers, 0, 'niemand in der Nähe → 0');
        // neues SPS, Socket mit SPS-Plug (meldet seine Länge)
        m = new ZoneModel();
        for (const [k, v] of [['DepthOthers', 1], ['DepthOthers_PointSeparation', 0.1], ['DepthOthers_CollisionTag_SPS/Plug/abc', true], ['DepthOthers_SenderLossyScaleZ', 0.25]]) m.feed('OGB/Socket/Vag/' + k, v);
        assert.ok(near(m.list()[0].values().penothers, 0.6), 'Socket-Tiefe mit gemeldeter Länge');
        // Socket mit fremdem Plug: Länge aus Geometrie geschätzt
        m = new ZoneModel();
        for (const [k, v] of [['DepthRadius', 0.2], ['DepthOthers_PointSeparation', 0.3], ['DepthOthers', 0.5]]) m.feed('OGB/Socket/Vag/' + k, v);
        assert.strictEqual(m.list()[0].values().penothers, 0, 'erst Annäherung: Länge 0.3 − 0.2 × 0.5 = 0.2 gemerkt, noch nicht drin');
        m.feed('OGB/Socket/Vag/DepthOthers', 1); m.feed('OGB/Socket/Vag/DepthOthers_PointSeparation', 0.05);
        assert.ok(near(m.list()[0].values().penothers, 0.75), 'dann Tiefe mit gemerkter Länge: 1 − 0.05/0.2');
        // ältere SPS ohne Abstand: DepthOthers ist schon die Tiefe
        m = new ZoneModel(); m.feed('OGB/Socket/Vag/DepthOthers', 0.7);
        assert.ok(near(m.list()[0].values().penothers, 0.7));
        // altes OGB, Orf: Länge aus Root/Tip, danach Tiefe beim Eindringen
        m = new ZoneModel();
        for (let i = 0; i < 4; i++) { m.feed('OGB/Orf/Vag/PenOthersNewRoot', 0.5); m.feed('OGB/Orf/Vag/PenOthersNewTip', 0.7); }
        m.feed('OGB/Orf/Vag/PenOthersNewTip', 1); m.feed('OGB/Orf/Vag/PenOthersNewRoot', 0.9);
        assert.ok(near(m.list()[0].values().penothers, 0.5), 'Root/Tip: 1 − (1 − 0.9)/0.2');
        // Close-Schalter (altes OGB): Wert zählt nur, wenn der Schalter an ist
        m = new ZoneModel(); m.feed('OGB/Pen/Dick/TouchOthers', 0.8); m.feed('OGB/Pen/Dick/TouchOthersClose', false);
        assert.strictEqual(m.list()[0].values().touchothers, 0);
        m.feed('OGB/Pen/Dick/TouchOthersClose', true);
        assert.ok(near(m.list()[0].values().touchothers, 0.8));
        // Touch-Zone, TPS nur ohne SPS
        m = new ZoneModel(); m.feed('OGB/Touch/Head/Others', 0.4);
        assert.ok(near(m.list()[0].values().touchothers, 0.4));
        m = new ZoneModel(); const tz = m.feed('TPS_Internal/Orf/Vag/Depth_In', 0.3);
        assert.ok(near(tz.values().penothers, 0.3) && !m.ignored(tz), 'TPS allein zählt');
        m.feed('OGB/Socket/Vag/DepthOthers', 0.1);
        assert.ok(m.ignored(tz) && m.list().every(z => z.sys !== 'tps'), 'mit SPS wird TPS ignoriert');
        // Erkennung: Hilfswerte sind keine Berührung
        for (const n of ['OGB/Socket/Vag/DepthOthers_PointSeparation', 'OGB/Socket/Vag/DepthOthers_SenderVelocityMagnitude', 'OGB/Socket/Vag/DepthOthers_CollisionTag_SPS/Plug/x', 'OGB/Pen/Dick/PenSelfNewRoot', 'OGB/Pen/Dick/TouchSelfClose'])
            assert.ok(H.parse(n) && H.parse(n).meta, 'Hilfswert: ' + n);
        assert.ok(!H.parse('OGB/Socket/Vag/DepthOthers').meta);
    });
};
