// GhostNode – Tanz-Import: Leser für *.nexusdance.json (Austausch-Format von VRC Nexus 9.5.2, Version 1).
// Eigene Umsetzung, keine externe Bibliothek: Unitys JsonUtility kann weder Wörterbücher ("rot", "morphs") noch
// verschachtelte Zahlenlisten ([[x,y,z], …]) lesen – deshalb ein kleiner eigener JSON-Leser. Zahlenlisten werden direkt als
// float[] bzw. flache Reihe (NxFlat) abgelegt, damit auch große Dateien (bis 50 MB) wenig Speicher brauchen.
// Nur im Editor (liegt in einem Editor-Ordner → Assembly-CSharp-Editor, kommt nie in einen Build/Upload).
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEngine;

namespace GhostNode.Dance.EditorTools
{
    /// <summary>Liste gleich langer Zahlenlisten ([[x,y,z], …]) flach gespeichert: Eintrag i, Wert k = data[i * stride + k].</summary>
    public sealed class NxFlat
    {
        public int stride;
        public float[] data;
        public int Count { get { return stride > 0 ? data.Length / stride : 0; } }
    }

    /// <summary>Kleiner JSON-Leser (RFC 8259). Ergebnis: Dictionary&lt;string, object&gt;, List&lt;object&gt;, float[], NxFlat, string, double, bool, null.</summary>
    public static class NxJson
    {
        public static object Parse(string text)
        {
            var p = new Reader(text);
            p.Ws();
            object v = p.Value(0);
            p.Ws();
            if (p.pos != text.Length) throw p.Err("Zeichen nach dem Ende");
            return v;
        }

        sealed class Reader
        {
            readonly string s;
            public int pos;
            public Reader(string s) { this.s = s; }

            public FormatException Err(string m) { return new FormatException("JSON: " + m + " (Zeichen " + pos + ")"); }

            public void Ws()
            {
                while (pos < s.Length)
                {
                    char c = s[pos];
                    if (c == ' ' || c == '\t' || c == '\n' || c == '\r') pos++; else break;
                }
            }

            public object Value(int depth)
            {
                if (depth > 64) throw Err("zu tief verschachtelt");
                if (pos >= s.Length) throw Err("unerwartetes Ende");
                char c = s[pos];
                if (c == '{') return Obj(depth);
                if (c == '[') return Arr(depth);
                if (c == '"') return Str();
                if (c == 't') { Word("true"); return true; }
                if (c == 'f') { Word("false"); return false; }
                if (c == 'n') { Word("null"); return null; }
                if (NumStart(c)) return Num();
                throw Err("unerwartetes Zeichen '" + c + "'");
            }

            static bool NumStart(char c) { return c == '-' || (c >= '0' && c <= '9'); }

            void Word(string w)
            {
                if (pos + w.Length > s.Length || string.CompareOrdinal(s, pos, w, 0, w.Length) != 0) throw Err("unbekanntes Wort");
                pos += w.Length;
            }

            Dictionary<string, object> Obj(int depth)
            {
                var o = new Dictionary<string, object>();
                pos++; Ws();
                if (pos < s.Length && s[pos] == '}') { pos++; return o; }
                while (true)
                {
                    Ws();
                    if (pos >= s.Length || s[pos] != '"') throw Err("Schlüssel erwartet");
                    string k = Str(); Ws();
                    if (pos >= s.Length || s[pos] != ':') throw Err("':' erwartet");
                    pos++; Ws();
                    o[k] = Value(depth + 1); Ws();
                    if (pos >= s.Length) throw Err("unerwartetes Ende");
                    if (s[pos] == ',') { pos++; continue; }
                    if (s[pos] == '}') { pos++; return o; }
                    throw Err("',' oder '}' erwartet");
                }
            }

            object Arr(int depth)
            {
                pos++; Ws();
                if (pos < s.Length && s[pos] == ']') { pos++; return new float[0]; }
                // Zahlenliste: direkt als float[] (null – z. B. NaN aus JavaScript – wird 0)
                if (pos < s.Length && (NumStart(s[pos]) || s[pos] == 'n'))
                {
                    var f = new List<float>();
                    while (true)
                    {
                        Ws();
                        if (pos < s.Length && s[pos] == 'n') { Word("null"); f.Add(0f); }
                        else if (pos < s.Length && NumStart(s[pos])) f.Add((float)Num());
                        else throw Err("Zahl erwartet");
                        Ws();
                        if (pos >= s.Length) throw Err("unerwartetes Ende");
                        if (s[pos] == ',') { pos++; continue; }
                        if (s[pos] == ']') { pos++; return f.ToArray(); }
                        throw Err("',' oder ']' erwartet");
                    }
                }
                var l = new List<object>();
                while (true)
                {
                    Ws();
                    l.Add(Value(depth + 1)); Ws();
                    if (pos >= s.Length) throw Err("unerwartetes Ende");
                    if (s[pos] == ',') { pos++; continue; }
                    if (s[pos] == ']') { pos++; break; }
                    throw Err("',' oder ']' erwartet");
                }
                // Liste gleich langer Zahlenlisten → flach
                int stride = -1;
                foreach (object e in l)
                {
                    var a = e as float[];
                    if (a == null || a.Length == 0 || (stride >= 0 && a.Length != stride)) { stride = -2; break; }
                    stride = a.Length;
                }
                if (stride <= 0) return l;
                var flat = new NxFlat { stride = stride, data = new float[stride * l.Count] };
                for (int i = 0; i < l.Count; i++) Array.Copy((float[])l[i], 0, flat.data, i * stride, stride);
                return flat;
            }

            string Str()
            {
                pos++; // "
                int start = pos;
                while (pos < s.Length && s[pos] != '"' && s[pos] != '\\') pos++;
                if (pos < s.Length && s[pos] == '"') { string fast = s.Substring(start, pos - start); pos++; return fast; }
                var sb = new StringBuilder(s, start, pos - start, pos - start + 16);
                while (true)
                {
                    if (pos >= s.Length) throw Err("Text ohne Ende");
                    char c = s[pos++];
                    if (c == '"') return sb.ToString();
                    if (c != '\\') { sb.Append(c); continue; }
                    if (pos >= s.Length) throw Err("Text ohne Ende");
                    char e = s[pos++];
                    switch (e)
                    {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u':
                            if (pos + 4 > s.Length) throw Err("\\u zu kurz");
                            int code;
                            if (!int.TryParse(s.Substring(pos, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out code)) throw Err("\\u ungültig");
                            sb.Append((char)code); pos += 4; break;
                        default: throw Err("unbekannte Escape-Folge");
                    }
                }
            }

            double Num()
            {
                int start = pos;
                while (pos < s.Length)
                {
                    char c = s[pos];
                    if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E') pos++; else break;
                }
                double d;
                if (!double.TryParse(s.Substring(start, pos - start), NumberStyles.Float, CultureInfo.InvariantCulture, out d)) throw Err("ungültige Zahl");
                if (double.IsNaN(d) || double.IsInfinity(d)) d = 0;
                return d;
            }
        }
    }

    public sealed class NxBone
    {
        public string name;
        public string parent;   // null = Wurzel
        public Vector3 rest;    // Ruheposition, normiert auf Körperhöhe 1.0, Unity-Achsen (Blick +Z)
    }

    public sealed class NxMorph
    {
        public string name;     // VMD-Morph-Name (oft Japanisch)
        public string target;   // Blendshape-Name im Ziel-Mesh ('' = gleich wie name)
        public float[] values;  // 0..1 je Bild
    }

    /// <summary>Inhalt einer *.nexusdance.json (Format "nexusdance", Version 1). Felder wie im gemeinsamen Austausch-Format.</summary>
    public sealed class NxDance
    {
        public const long MaxBytes = 50L * 1024 * 1024, WarnBytes = 20L * 1024 * 1024;
        public const int MaxFrames = 30 * 60 * 30; // 30 Minuten bei 30 fps

        public string path, app = "";
        public int version, fps = 30, frames;
        public float duration;
        public string srcMotion = "", srcModel = "", srcCamera = "", srcProp = "";
        public string crMotion = "", crCamera = "", crMusic = "", crStage = "", crNote = "";
        public float height = 1f;
        // optional (nicht im Grundformat; Standardwerte, falls die App sie nicht schreibt):
        //   skeleton.height_m      – Größe der Bezugsfigur in Metern (Standard 1,6 m = 20 MMD-Einheiten × 0,08)
        //   skeleton.eye_height_m  – Augenhöhe der Bezugsfigur in Metern (Standard 0,93 × height_m)
        public float refHeightM = 1.6f, eyeHeightM;
        public readonly List<NxBone> bones = new List<NxBone>();
        public Vector3[] hipsPos;
        public readonly Dictionary<string, Quaternion[]> rot = new Dictionary<string, Quaternion[]>();
        public readonly List<NxMorph> morphs = new List<NxMorph>();
        public bool hasCamera;
        public Vector3[] camPos;
        public Quaternion[] camRot;
        public float[] camDist, camFov;
        public bool hasProp;
        public string propName = "";
        public Vector3[] propPos;
        public Quaternion[] propRot;
        public bool optWriteDefaults = true, optDropEyeJaw = true, optNoGesture = true;
        public readonly List<string> warnings = new List<string>();

        public float Dt { get { return 1f / fps; } }
        public float Length { get { return frames > 1 ? (frames - 1) / (float)fps : 0f; } }

        public NxBone Bone(string n)
        {
            foreach (var b in bones) if (b.name == n) return b;
            return null;
        }

        public static NxDance Load(string file)
        {
            var info = new FileInfo(file);
            if (!info.Exists) throw new FileNotFoundException("Datei nicht gefunden", file);
            if (info.Length > MaxBytes) throw new InvalidDataException("Datei größer als 50 MB – bitte in VRC Nexus kürzer exportieren.");
            var root = NxJson.Parse(File.ReadAllText(file, Encoding.UTF8)) as Dictionary<string, object>;
            if (root == null) throw new InvalidDataException("Kein JSON-Objekt.");
            var d = new NxDance { path = file };
            if (info.Length > WarnBytes) d.warnings.Add("Große Datei (" + (info.Length / (1024 * 1024)) + " MB) – Import kann etwas dauern.");
            if (!file.EndsWith(".nexusdance.json", StringComparison.OrdinalIgnoreCase)) d.warnings.Add("Dateiname endet nicht auf .nexusdance.json.");
            if (Str(root, "format") != "nexusdance") throw new InvalidDataException("Kein nexusdance-Format (Feld \"format\").");
            d.version = (int)Num(root, "version", 0);
            if (d.version != 1) throw new InvalidDataException("Version " + d.version + " wird nicht unterstützt (erwartet 1) – Unity-Werkzeuge aktualisieren.");
            d.app = Str(root, "app");
            d.fps = (int)Num(root, "fps", 30);
            if (d.fps < 1 || d.fps > 240) throw new InvalidDataException("fps außerhalb 1–240.");
            d.frames = (int)Num(root, "frames", 0);
            if (d.frames < 1 || d.frames > MaxFrames) throw new InvalidDataException("Bildanzahl (frames) ungültig.");
            d.duration = (float)Num(root, "duration", (d.frames - 1) / (double)d.fps);

            var src = Obj(root, "source");
            if (src != null) { d.srcMotion = Str(src, "motion"); d.srcModel = Str(src, "model"); d.srcCamera = Str(src, "camera"); d.srcProp = Str(src, "prop"); }
            var cr = Obj(root, "credits");
            if (cr != null) { d.crMotion = Str(cr, "motion"); d.crCamera = Str(cr, "camera"); d.crMusic = Str(cr, "music"); d.crStage = Str(cr, "stage"); d.crNote = Str(cr, "note"); }

            var sk = Obj(root, "skeleton");
            if (sk == null) throw new InvalidDataException("Block \"skeleton\" fehlt.");
            d.height = (float)Num(sk, "height", 1.0);
            if (d.height <= 0f) d.height = 1f;
            d.refHeightM = (float)Num(sk, "height_m", 1.6);
            if (d.refHeightM < 0.3f || d.refHeightM > 5f) d.refHeightM = 1.6f;
            d.eyeHeightM = (float)Num(sk, "eye_height_m", 0.93 * d.refHeightM);
            object bl;
            if (sk.TryGetValue("bones", out bl) && bl is List<object>)
            {
                foreach (object o in (List<object>)bl)
                {
                    var b = o as Dictionary<string, object>;
                    if (b == null) continue;
                    var nb = new NxBone { name = Str(b, "name"), parent = StrOrNull(b, "parent"), rest = Vec(b, "rest") };
                    if (nb.name.Length > 0) d.bones.Add(nb);
                }
            }
            if (d.bones.Count == 0) throw new InvalidDataException("Skelett ohne Knochen.");

            var mo = Obj(root, "motion");
            if (mo == null) throw new InvalidDataException("Block \"motion\" fehlt.");
            d.hipsPos = Vec3s(d, mo, "hips_pos", "motion.hips_pos");
            var rot = Obj(mo, "rot");
            if (rot != null)
                foreach (var kv in rot) { var q = Quats(d, kv.Value, "motion.rot." + kv.Key); if (q != null) d.rot[kv.Key] = q; }
            if (d.rot.Count == 0) d.warnings.Add("Keine Knochen-Drehungen in motion.rot.");

            var mph = Obj(root, "morphs");
            if (mph != null)
            {
                foreach (var kv in mph)
                {
                    var m = kv.Value as Dictionary<string, object>;
                    if (m == null) continue;
                    var v = Floats(d, m.ContainsKey("values") ? m["values"] : null, "morphs." + kv.Key);
                    if (v == null) continue;
                    for (int i = 0; i < v.Length; i++) v[i] = Mathf.Clamp01(v[i]); // MMD begrenzt intern auf 0..1
                    d.morphs.Add(new NxMorph { name = kv.Key, target = Str(m, "target"), values = v });
                }
            }

            var cam = Obj(root, "camera");
            if (cam != null)
            {
                d.camPos = Vec3s(d, cam, "target_pos", "camera.target_pos");
                d.camRot = Quats(d, cam.ContainsKey("target_rot") ? cam["target_rot"] : null, "camera.target_rot");
                d.camDist = Floats(d, cam.ContainsKey("distance") ? cam["distance"] : null, "camera.distance");
                d.camFov = Floats(d, cam.ContainsKey("fov") ? cam["fov"] : null, "camera.fov");
                d.hasCamera = d.camPos != null && d.camRot != null && d.camDist != null && d.camFov != null;
                if (!d.hasCamera) d.warnings.Add("Kamera-Block unvollständig – wird übersprungen.");
            }
            var pr = Obj(root, "prop");
            if (pr != null)
            {
                d.propName = Str(pr, "name");
                d.propPos = Vec3s(d, pr, "pos", "prop.pos");
                d.propRot = Quats(d, pr.ContainsKey("rot") ? pr["rot"] : null, "prop.rot");
                d.hasProp = d.propPos != null && d.propRot != null;
                if (!d.hasProp) d.warnings.Add("Requisiten-Block unvollständig – wird übersprungen.");
            }
            var op = Obj(root, "options");
            if (op != null)
            {
                d.optWriteDefaults = Bool(op, "write_defaults", true);
                d.optDropEyeJaw = Bool(op, "drop_eye_jaw", true);
                d.optNoGesture = Bool(op, "no_gesture_control", true);
            }
            return d;
        }

        // ---------------------------------------------------------------- Hilfen
        static Dictionary<string, object> Obj(Dictionary<string, object> o, string k)
        {
            object v; return o.TryGetValue(k, out v) ? v as Dictionary<string, object> : null;
        }
        static string Str(Dictionary<string, object> o, string k)
        {
            object v; return o.TryGetValue(k, out v) && v is string ? (string)v : "";
        }
        static string StrOrNull(Dictionary<string, object> o, string k)
        {
            object v; return o.TryGetValue(k, out v) && v is string && ((string)v).Length > 0 ? (string)v : null;
        }
        static double Num(Dictionary<string, object> o, string k, double def)
        {
            object v; return o.TryGetValue(k, out v) && v is double ? (double)v : def;
        }
        static bool Bool(Dictionary<string, object> o, string k, bool def)
        {
            object v; return o.TryGetValue(k, out v) && v is bool ? (bool)v : def;
        }
        static Vector3 Vec(Dictionary<string, object> o, string k)
        {
            object v; var a = o.TryGetValue(k, out v) ? v as float[] : null;
            return a != null && a.Length >= 3 ? new Vector3(a[0], a[1], a[2]) : Vector3.zero;
        }

        /// <summary>Zu kurze Spuren werden mit dem letzten Wert aufgefüllt (Warnung), zu lange abgeschnitten.</summary>
        int Fit(int n, string what)
        {
            if (n != frames) warnings.Add(what + ": " + n + " statt " + frames + " Bilder" + (n < frames ? " – letzter Wert wird gehalten." : " – Rest ignoriert."));
            return n;
        }

        static Vector3[] Vec3s(NxDance d, Dictionary<string, object> o, string k, string what)
        {
            object v;
            var f = o.TryGetValue(k, out v) ? v as NxFlat : null;
            if (f == null || f.stride < 3 || f.Count == 0) { if (v != null) d.warnings.Add(what + ": unerwartetes Format."); return null; }
            int n = d.Fit(f.Count, what);
            var r = new Vector3[d.frames];
            for (int i = 0; i < d.frames; i++) { int j = Math.Min(i, n - 1) * f.stride; r[i] = new Vector3(f.data[j], f.data[j + 1], f.data[j + 2]); }
            return r;
        }

        static Quaternion[] Quats(NxDance d, object v, string what)
        {
            var f = v as NxFlat;
            if (f == null || f.stride != 4 || f.Count == 0) { if (v != null) d.warnings.Add(what + ": unerwartetes Format."); return null; }
            int n = d.Fit(f.Count, what);
            var r = new Quaternion[d.frames];
            for (int i = 0; i < d.frames; i++)
            {
                int j = Math.Min(i, n - 1) * 4;
                var q = new Quaternion(f.data[j], f.data[j + 1], f.data[j + 2], f.data[j + 3]);
                float m = Mathf.Sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
                r[i] = m > 1e-6f ? new Quaternion(q.x / m, q.y / m, q.z / m, q.w / m) : Quaternion.identity;
            }
            return r;
        }

        static float[] Floats(NxDance d, object v, string what)
        {
            var a = v as float[];
            if (a == null || a.Length == 0) { if (v != null) d.warnings.Add(what + ": unerwartetes Format."); return null; }
            int n = d.Fit(a.Length, what);
            var r = new float[d.frames];
            for (int i = 0; i < d.frames; i++) r[i] = a[Math.Min(i, n - 1)];
            return r;
        }
    }
}
#endif
