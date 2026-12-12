// VRC Nexus – SteamVR-Overlay-Helfer.
// Wird von der Electron-App gestartet. Protokoll:
//   stdin  (binär): [1 Byte Typ][uint32 Länge LE][Daten]
//                   Typ 1 = Bild: uint32 Breite, uint32 Höhe, Pixel BGRA (von Electron)  → SetOverlayRaw (RGBA)
//                   Typ 3 = Bild für das HUD (Infos & Untertitel), gleiches Format wie Typ 1
//                   Typ 2 = Befehl als JSON-Text, z. B. {"cmd":"show"} {"cmd":"hide"} {"cmd":"toggle"} {"cmd":"mode","mode":"wrist","hand":"left","width":0.28,"alpha":0.95}
//   stdout (Text):  eine JSON-Zeile pro Ereignis: ready, error, mouse (move/down/up, x, y in Pixeln), scroll, visible, quit
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Valve.VR;

namespace NexusOverlay
{
    internal static class Program
    {
        static readonly object Lock = new object();
        static byte[] frame; static uint fw, fh; static bool frameNew;
        static byte[] infoFrame; static uint iw, ih; static bool infoNew;
        static ulong info; static bool infoOn; static string infoPlace = "wrist"; static float infoWidth = 0.28f, infoAlpha = 0.9f;
        // 3.8.4: HUD im Headset frei (Abstand/X/Y/Neigung) und am Arm verschiebbar
        static float infoX = 0f, infoY = -0.32f, infoZ = 1.1f, infoTilt = 0f, infoArm = 0.27f;
        static string pendingCmd;
        static ulong dash, thumb, hud;
        static bool hudVisible;
        static string mode = "wrist", hand = "left";
        static float width = 0.30f, alpha = 0.96f, distance = 1.2f;
        // 3.8.4: Lage des Arm-Fensters (Neigung, Versatz) und Höhe „frei vor mir“
        static float tilt = 60f, offX = 0.02f, offY = 0.03f, offZ = 0.12f, frontY = -0.1f;
        static uint curW = 1024, curH = 640;
        static bool gaze = true, interactive = true;
        static ulong actSet, actToggle, actHand;   // 8.0.5: Handmenü
        static long lastGaze, lastFps, lastDev;
        static readonly Compositor_FrameTiming[] timings = new Compositor_FrameTiming[90];
        static volatile bool running = true;

        static void Out(string json) { lock (Console.Out) { Console.Out.WriteLine(json); Console.Out.Flush(); } }
        static string Q(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (char c in s ?? "")
            {
                if (c == '\\') sb.Append("\\\\");
                else if (c == '"') sb.Append("\\\"");
                else if (c < 0x20) sb.Append(c == '\n' || c == '\r' || c == '\t' ? " " : "?");
                else sb.Append(c);
            }
            return sb.Append('"').ToString();
        }

        static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            string icon = args.Length > 0 && args[0] != "--manifest" ? args[0] : "";
            bool noDash = args.Skip(1).Contains("nodash");   // 3.3: nur VR-Bewegung, ohne Dashboard-Reiter
            for (int ai = 0; ai + 1 < args.Length; ai++) if (args[ai] == "--manifest" && ManifestPathOk(args[ai + 1])) manifestOverride = args[ai + 1];   // 9.8: eigene Belegung gleich beim Start
            var err = EVRInitError.None;
            OpenVR.Init(ref err, EVRApplicationType.VRApplication_Overlay);
            if (err != EVRInitError.None) { Out("{\"ev\":\"error\",\"msg\":" + Q("SteamVR nicht erreichbar: " + err) + "}"); return 2; }
            var ov = OpenVR.Overlay;
            if (!noDash && ov.CreateDashboardOverlay("de.ghostnode.vrcnexus.dash", "VRC Nexus", ref dash, ref thumb) != EVROverlayError.None) { Out("{\"ev\":\"error\",\"msg\":\"Dashboard-Overlay konnte nicht angelegt werden (läuft VRC Nexus doppelt?)\"}"); return 3; }
            ov.CreateOverlay("de.ghostnode.vrcnexus.hud", "VRC Nexus (Handgelenk)", ref hud);
            ov.CreateOverlay("de.ghostnode.vrcnexus.info", "VRC Nexus (Infos & Untertitel)", ref info);
            ov.SetOverlaySortOrder(info, 9);
            if (icon != "" && File.Exists(icon)) ov.SetOverlayFromFile(thumb, icon);
            foreach (var h in new[] { dash, hud })
            {
                ov.SetOverlayInputMethod(h, VROverlayInputMethod.Mouse);
                ov.SetOverlayFlag(h, VROverlayFlags.SendVRSmoothScrollEvents, true);
                ov.SetOverlayFlag(h, VROverlayFlags.EnableClickStabilization, true);
            }
            // Laser-Koordinaten in Pixeln der Seite melden (Standard wäre 0…1 → jeder Klick landet links oben)
            SetMouseScale(curW, curH);
            ov.SetOverlayWidthInMeters(dash, 2.4f);
            ov.SetOverlayFlag(hud, VROverlayFlags.MakeOverlaysInteractiveIfVisible, true);
            ov.SetOverlaySortOrder(hud, 10);
            ApplyLayout();
            SetupInput();
            new Thread(ReadInput) { IsBackground = true }.Start();
            Out("{\"ev\":\"ready\"}");

            var ev = new VREvent_t();
            uint evSize = (uint)Marshal.SizeOf(typeof(VREvent_t));
            while (running)
            {
                byte[] f = null, fi = null; uint w = 0, hgt = 0, wi = 0, hi = 0; string cmd = null;
                lock (Lock)
                {
                    if (frameNew) { f = frame; w = fw; hgt = fh; frameNew = false; }
                    if (infoNew) { fi = infoFrame; wi = iw; hi = ih; infoNew = false; }
                    cmd = pendingCmd; pendingCmd = null;
                }
                if (cmd != null) foreach (var c in cmd.Split('\n')) if (c.Trim() != "") Command(c);
                if (f != null) Upload(f, w, hgt);
                if (fi != null && infoOn) UploadInfo(fi, wi, hi);
                foreach (var h in new[] { dash, hud })
                    while (ov.PollNextOverlayEvent(h, ref ev, evSize)) HandleEvent(ev);
                while (OpenVR.System.PollNextEvent(ref ev, evSize))
                {
                    if (ev.eventType == (uint)EVREventType.VREvent_Quit) { Out("{\"ev\":\"quit\"}"); OpenVR.System.AcknowledgeQuit_Exiting(); running = false; }
                    else if (ev.eventType == (uint)EVREventType.VREvent_Input_BindingLoadSuccessful || ev.eventType == (uint)EVREventType.VREvent_Input_BindingLoadFailed
                        || ev.eventType == (uint)EVREventType.VREvent_Input_ActionManifestReloaded || ev.eventType == (uint)EVREventType.VREvent_TrackedDeviceActivated) bindDirty = true;   // 9.8: echte Belegung neu lesen
                }
                if (bindDirty || Environment.TickCount - lastBind > 10000) { bindDirty = false; lastBind = Environment.TickCount; ReportBindings(); }   // Rückfall: alle 10 s, gesendet wird nur bei Änderung
                PollInput();
                try { SpaceTick(); } catch (Exception e) { Out("{\"ev\":\"space_error\",\"msg\":" + Q(e.Message) + "}"); spOn = false; }
                if (hudVisible && gaze && Environment.TickCount - lastGaze > 100) { lastGaze = Environment.TickCount; GazeCheck(); }
                if (Environment.TickCount - lastFps > 1000) { lastFps = Environment.TickCount; ReportFps(); }
                if (Environment.TickCount - lastDev > 5000) { lastDev = Environment.TickCount; ReportDevices(); }   // 9.0: Geräte & Akkus
                if (findOn) { try { FindTick(); } catch (Exception) { findOn = false; } }
                Thread.Sleep(11);
            }
            if (spMoved) { try { SpaceReset(); } catch (Exception) { } }   // beim Beenden den ursprünglichen Spielbereich wiederherstellen
            OpenVR.Shutdown();
            return 0;
        }

        // =====================================================================================================
        // 9.0 SteamVR-Werkzeuge: Geräte (Headset, Controller, Tracker, Basisstationen) mit Akku/Laden/Verbindung,
        // Spielbereich-Größe, aktuelle Render-Auflösung; Controller/Tracker zum Wiederfinden vibrieren lassen;
        // Render-Auflösung (Supersampling) schnell umstellen bzw. zurück auf „automatisch“.
        // =====================================================================================================
        static string Prop(uint i, ETrackedDeviceProperty p)
        {
            var e = ETrackedPropertyError.TrackedProp_Success;
            var sb = new StringBuilder(256);
            OpenVR.System.GetStringTrackedDeviceProperty(i, p, sb, 256, ref e);
            return e == ETrackedPropertyError.TrackedProp_Success ? sb.ToString() : "";
        }
        static void ReportDevices()
        {
            try
            {
                var sys = OpenVR.System; if (sys == null) return;
                var ci = System.Globalization.CultureInfo.InvariantCulture;
                var sb = new StringBuilder("{\"ev\":\"devices\",\"list\":[");
                bool first = true;
                sys.GetDeviceToAbsoluteTrackingPose(ETrackingUniverseOrigin.TrackingUniverseStanding, 0, devPoses);
                for (uint i = 0; i < OpenVR.k_unMaxTrackedDeviceCount; i++)
                {
                    var cls = sys.GetTrackedDeviceClass(i);
                    if (cls == ETrackedDeviceClass.Invalid) continue;
                    var e = ETrackedPropertyError.TrackedProp_Success;
                    bool hasBat = sys.GetBoolTrackedDeviceProperty(i, ETrackedDeviceProperty.Prop_DeviceProvidesBatteryStatus_Bool, ref e) && e == ETrackedPropertyError.TrackedProp_Success;
                    float bat = hasBat ? sys.GetFloatTrackedDeviceProperty(i, ETrackedDeviceProperty.Prop_DeviceBatteryPercentage_Float, ref e) : -1f;
                    bool chg = hasBat && sys.GetBoolTrackedDeviceProperty(i, ETrackedDeviceProperty.Prop_DeviceIsCharging_Bool, ref e);
                    string c = cls == ETrackedDeviceClass.HMD ? "hmd" : cls == ETrackedDeviceClass.Controller ? "controller" : cls == ETrackedDeviceClass.GenericTracker ? "tracker" : cls == ETrackedDeviceClass.TrackingReference ? "base" : "other";
                    var role = sys.GetControllerRoleForTrackedDeviceIndex(i);
                    string r = role == ETrackedControllerRole.LeftHand ? "left" : role == ETrackedControllerRole.RightHand ? "right" : "";
                    string tr = Prop(i, ETrackedDeviceProperty.Prop_ControllerType_String);
                    if (!first) sb.Append(','); first = false;
                    sb.Append("{\"i\":").Append(i).Append(",\"cls\":").Append(Q(c)).Append(",\"role\":").Append(Q(r))
                      .Append(",\"model\":").Append(Q(Prop(i, ETrackedDeviceProperty.Prop_ModelNumber_String))).Append(",\"maker\":").Append(Q(Prop(i, ETrackedDeviceProperty.Prop_ManufacturerName_String)))
                      .Append(",\"serial\":").Append(Q(Prop(i, ETrackedDeviceProperty.Prop_SerialNumber_String))).Append(",\"type\":").Append(Q(tr))
                      .Append(",\"on\":").Append(sys.IsTrackedDeviceConnected(i) ? "true" : "false").Append(",\"trk\":").Append(Q(TrackState(devPoses[i])));
                    if (cls == ETrackedDeviceClass.GenericTracker) sb.Append(",\"trole\":").Append(Q(TrackerRole(Prop(i, ETrackedDeviceProperty.Prop_RegisteredDeviceType_String))));
                    sb.Append(",\"bat\":").Append(hasBat ? Math.Round(bat * 100).ToString(ci) : "-1").Append(",\"chg\":").Append(chg ? "true" : "false").Append('}');
                }
                sb.Append(']');
                float w = 0, d = 0;
                if (OpenVR.Chaperone != null && OpenVR.Chaperone.GetPlayAreaSize(ref w, ref d)) sb.Append(",\"area\":[").Append(w.ToString("0.00", ci)).Append(',').Append(d.ToString("0.00", ci)).Append(']');
                if (OpenVR.Settings != null)
                {
                    var se = EVRSettingsError.None;
                    float ss = OpenVR.Settings.GetFloat("steamvr", "supersampleScale", ref se);
                    bool man = OpenVR.Settings.GetBool("steamvr", "supersampleManualOverride", ref se);
                    sb.Append(",\"ss\":").Append(ss.ToString("0.00", ci)).Append(",\"ss_manual\":").Append(man ? "true" : "false");
                }
                uint rw = 0, rh = 0; sys.GetRecommendedRenderTargetSize(ref rw, ref rh);
                sb.Append(",\"render\":[").Append(rw).Append(',').Append(rh).Append("]}");
                Out(sb.ToString());
            }
            catch (Exception e) { Out("{\"ev\":\"devices_error\",\"msg\":" + Q(e.Message) + "}"); }
        }
        static readonly TrackedDevicePose_t[] devPoses = new TrackedDevicePose_t[OpenVR.k_unMaxTrackedDeviceCount];
        static string TrackState(TrackedDevicePose_t p)
        {
            if (!p.bDeviceIsConnected) return "none";
            switch (p.eTrackingResult)
            {
                case ETrackingResult.Running_OK: return p.bPoseIsValid ? "ok" : "lost";
                case ETrackingResult.Running_OutOfRange: return "range";
                case ETrackingResult.Calibrating_InProgress: case ETrackingResult.Calibrating_OutOfRange: return "calib";
                case ETrackingResult.Fallback_RotationOnly: return "rot";
                default: return "init";
            }
        }
        /** Tracker-Rolle aus den SteamVR-Einstellungen (Abschnitt „trackers“, Schlüssel /devices/<Treiber>/<Gerät>) – nur lesen, nie schreiben */
        static string TrackerRole(string reg)
        {
            if (string.IsNullOrEmpty(reg) || OpenVR.Settings == null) return "";
            var se = EVRSettingsError.None;
            var sb = new StringBuilder(128);
            OpenVR.Settings.GetString("trackers", "/devices/" + reg, sb, 128, ref se);
            return se == EVRSettingsError.None ? sb.ToString() : "";
        }

        // ---------- 9.0 📐 Spielbereich-Profile: lesen / prüfen / schreiben ----------
        static string F(float v) => v.ToString("R", System.Globalization.CultureInfo.InvariantCulture);
        static float[] MatArr(HmdMatrix34_t m) => new[] { m.m0, m.m1, m.m2, m.m3, m.m4, m.m5, m.m6, m.m7, m.m8, m.m9, m.m10, m.m11 };
        static string Arr(float[] a) => "[" + string.Join(",", a.Select(F)) + "]";
        /** Zahlen-Liste "key":[…] aus dem Befehl; null, wenn sie fehlt oder etwas keine endliche Zahl ist */
        static float[] NumArr(string json, string key)
        {
            var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\\[([^\\]]*)\\]");
            if (!m.Success) return null;
            string body = m.Groups[1].Value.Trim();
            if (body == "") return new float[0];
            var parts = body.Split(',');
            var o = new float[parts.Length];
            for (int i = 0; i < parts.Length; i++)
                if (!float.TryParse(parts[i].Trim(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out o[i]) || float.IsNaN(o[i]) || float.IsInfinity(o[i])) return null;
            return o;
        }
        /** Pose prüfen: Drehteil orthonormal, keine Spiegelung, Verschiebung ≤ 200 m (wie backend/vrtools.js) */
        static bool PoseOk(float[] m)
        {
            if (m == null || m.Length != 12) return false;
            float[] r = { m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10] };
            for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++)
            {
                float d = r[i * 3] * r[j * 3] + r[i * 3 + 1] * r[j * 3 + 1] + r[i * 3 + 2] * r[j * 3 + 2];
                if (Math.Abs(d - (i == j ? 1 : 0)) > 0.02f) return false;
            }
            float det = r[0] * (r[4] * r[8] - r[5] * r[7]) - r[1] * (r[3] * r[8] - r[5] * r[6]) + r[2] * (r[3] * r[7] - r[4] * r[6]);
            return Math.Abs(det - 1) <= 0.05f && Math.Abs(m[3]) <= 200 && Math.Abs(m[7]) <= 200 && Math.Abs(m[11]) <= 200;
        }
        static HmdMatrix34_t ToMat(float[] f) => M(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8], f[9], f[10], f[11]);
        static void AreaFail(string ev, string id, string msg) => Out("{\"ev\":\"" + ev + "\",\"id\":" + Q(id) + ",\"ok\":false,\"msg\":" + Q(msg) + "}");
        static void AreaGet(string id)
        {
            var cs = OpenVR.ChaperoneSetup;
            if (cs == null) { AreaFail("area", id, "Raumeinrichtung nicht verfügbar"); return; }
            if (spMoved) { AreaFail("area", id, "VR-Bewegung ist verschoben – erst zurücksetzen"); return; }
            cs.RevertWorkingCopy();   // Arbeitskopie = aktueller (Live-)Stand
            var std = new HmdMatrix34_t(); var sit = new HmdMatrix34_t();
            float w = 0, d = 0;
            if (!cs.GetWorkingStandingZeroPoseToRawTrackingPose(ref std)) { AreaFail("area", id, "Kein Spielbereich eingerichtet"); return; }
            bool hasSit = cs.GetWorkingSeatedZeroPoseToRawTrackingPose(ref sit);
            cs.GetWorkingPlayAreaSize(ref w, ref d);
            HmdQuad_t[] q; if (!cs.GetWorkingCollisionBoundsInfo(out q) || q == null) q = new HmdQuad_t[0];
            var b = new float[q.Length * 12];
            for (int i = 0; i < q.Length; i++)
            {
                var c = new[] { q[i].vCorners0, q[i].vCorners1, q[i].vCorners2, q[i].vCorners3 };
                for (int k = 0; k < 4; k++) { b[i * 12 + k * 3] = c[k].v0; b[i * 12 + k * 3 + 1] = c[k].v1; b[i * 12 + k * 3 + 2] = c[k].v2; }
            }
            Out("{\"ev\":\"area\",\"id\":" + Q(id) + ",\"ok\":true,\"std\":" + Arr(MatArr(std)) + (hasSit ? ",\"sit\":" + Arr(MatArr(sit)) : "")
                + ",\"size\":[" + F(w) + "," + F(d) + "],\"bounds\":" + Arr(b) + "}");
        }
        /** erst alles prüfen, dann in die Arbeitskopie schreiben, zurücklesen – erst danach übernehmen (CommitWorkingCopy) */
        static void AreaSet(string json)
        {
            string id = Str(json, "id") ?? "";
            var cs = OpenVR.ChaperoneSetup;
            if (cs == null) { AreaFail("area_set", id, "Raumeinrichtung nicht verfügbar"); return; }
            if (spMoved) { AreaFail("area_set", id, "VR-Bewegung ist verschoben – erst zurücksetzen"); return; }
            float[] std = NumArr(json, "std"), sit = NumArr(json, "sit"), size = NumArr(json, "size"), b = NumArr(json, "bounds");
            if (!PoseOk(std)) { AreaFail("area_set", id, "Nullpunkt (stehend) ungültig"); return; }
            if (sit != null && !PoseOk(sit)) { AreaFail("area_set", id, "Nullpunkt (sitzend) ungültig"); return; }
            if (size == null || size.Length != 2 || size[0] < 0 || size[1] < 0 || size[0] > 100 || size[1] > 100) { AreaFail("area_set", id, "Größe ungültig"); return; }
            if (b == null || b.Length % 12 != 0 || b.Length > 2000 * 12 || b.Any(v => Math.Abs(v) > 200)) { AreaFail("area_set", id, "Begrenzung ungültig"); return; }
            var q = new HmdQuad_t[b.Length / 12];
            for (int i = 0; i < q.Length; i++)
            {
                int o = i * 12;
                q[i] = new HmdQuad_t
                {
                    vCorners0 = new HmdVector3_t { v0 = b[o], v1 = b[o + 1], v2 = b[o + 2] },
                    vCorners1 = new HmdVector3_t { v0 = b[o + 3], v1 = b[o + 4], v2 = b[o + 5] },
                    vCorners2 = new HmdVector3_t { v0 = b[o + 6], v1 = b[o + 7], v2 = b[o + 8] },
                    vCorners3 = new HmdVector3_t { v0 = b[o + 9], v1 = b[o + 10], v2 = b[o + 11] },
                };
            }
            try
            {
                cs.RevertWorkingCopy();
                var ms = ToMat(std);
                cs.SetWorkingStandingZeroPoseToRawTrackingPose(ref ms);
                if (sit != null) { var mt = ToMat(sit); cs.SetWorkingSeatedZeroPoseToRawTrackingPose(ref mt); }
                cs.SetWorkingPlayAreaSize(size[0], size[1]);
                cs.SetWorkingCollisionBoundsInfo(q);
                // zurücklesen: ist die Arbeitskopie wirklich so angekommen?
                var chk = new HmdMatrix34_t();
                if (!cs.GetWorkingStandingZeroPoseToRawTrackingPose(ref chk) || Math.Abs(chk.m3 - std[3]) > 0.001f || Math.Abs(chk.m7 - std[7]) > 0.001f || Math.Abs(chk.m11 - std[11]) > 0.001f)
                { cs.RevertWorkingCopy(); AreaFail("area_set", id, "Arbeitskopie nicht übernommen"); return; }
                if (!cs.CommitWorkingCopy(EChaperoneConfigFile.Live)) { cs.RevertWorkingCopy(); AreaFail("area_set", id, "SteamVR hat den Spielbereich nicht übernommen"); return; }
            }
            catch (Exception e) { try { cs.RevertWorkingCopy(); } catch (Exception) { } AreaFail("area_set", id, e.Message); return; }
            haveOrig = false;   // VR-Bewegung: neuen Ursprung beim nächsten Greifen lesen
            Out("{\"ev\":\"area_set\",\"id\":" + Q(id) + ",\"ok\":true}");
            ReportDevices();
        }

        // ---------- 9.0 📍 Tracker finden: blinkender Ring über dem Tracker (Tracker vibrieren meist nicht) ----------
        static ulong findOv; static uint findDev; static long findUntil; static bool findOn;
        static readonly TrackedDevicePose_t[] findPoses = new TrackedDevicePose_t[OpenVR.k_unMaxTrackedDeviceCount];
        static void FindStart(uint index, int ms)
        {
            var ov = OpenVR.Overlay;
            if (index >= OpenVR.k_unMaxTrackedDeviceCount) { Out("{\"ev\":\"find\",\"ok\":false}"); return; }
            if (findOv == 0)
            {
                if (ov.CreateOverlay("de.ghostnode.vrcnexus.find", "VRC Nexus (Tracker finden)", ref findOv) != EVROverlayError.None) { findOv = 0; Out("{\"ev\":\"find\",\"ok\":false}"); return; }
                const int N = 64; var px = new byte[N * N * 4];   // RGBA: goldener Ring mit hellem Punkt in der Mitte
                for (int y = 0; y < N; y++) for (int x = 0; x < N; x++)
                {
                    double fx = x - N / 2 + 0.5, fy = y - N / 2 + 0.5, r = Math.Sqrt(fx * fx + fy * fy) / (N / 2);
                    int o = (y * N + x) * 4;
                    bool ring = r > 0.62 && r < 0.98, dot = r < 0.22;
                    px[o] = ring ? (byte)245 : (byte)56; px[o + 1] = ring ? (byte)194 : (byte)213; px[o + 2] = ring ? (byte)66 : (byte)230; px[o + 3] = ring || dot ? (byte)255 : (byte)0;
                }
                var h = GCHandle.Alloc(px, GCHandleType.Pinned);
                try { ov.SetOverlayRaw(findOv, h.AddrOfPinnedObject(), N, N, 4); } finally { h.Free(); }
                ov.SetOverlayWidthInMeters(findOv, 0.16f);
                ov.SetOverlaySortOrder(findOv, 20);
            }
            findDev = index; findUntil = Environment.TickCount + Math.Max(1000, Math.Min(15000, ms)); findOn = true;
            Out("{\"ev\":\"find\",\"ok\":true,\"i\":" + index + "}");
        }
        /** Ring über den Tracker setzen, zum Kopf drehen und blinken lassen */
        static void FindTick()
        {
            var ov = OpenVR.Overlay;
            long now = Environment.TickCount;
            if (now > findUntil) { findOn = false; ov.HideOverlay(findOv); return; }
            OpenVR.System.GetDeviceToAbsoluteTrackingPose(ETrackingUniverseOrigin.TrackingUniverseStanding, 0, findPoses);
            var t = findPoses[findDev]; var hm = findPoses[0].mDeviceToAbsoluteTracking;
            if (!t.bPoseIsValid) { ov.HideOverlay(findOv); return; }
            var p = t.mDeviceToAbsoluteTracking;
            float dx = hm.m3 - p.m3, dz = hm.m11 - p.m11, len = (float)Math.Sqrt(dx * dx + dz * dz);
            if (len < 0.001f) { dx = 0; dz = 1; len = 1; }
            float sn = dx / len, cs = dz / len;   // Vorderseite (+Z) zum Kopf
            var m = M(cs, 0, sn, p.m3, 0, 1, 0, p.m7 + 0.12f, -sn, 0, cs, p.m11);
            ov.SetOverlayTransformAbsolute(findOv, ETrackingUniverseOrigin.TrackingUniverseStanding, ref m);
            ov.SetOverlayAlpha(findOv, (now / 250) % 2 == 0 ? 1f : 0.25f);
            ov.ShowOverlay(findOv);
        }

        /** Controller/Tracker kurz vibrieren lassen (zum Wiederfinden) – in eigenem Faden, damit die Schleife weiterläuft */
        static void Haptic(uint index, int ms)
        {
            ms = Math.Max(100, Math.Min(3000, ms));
            new Thread(() =>
            {
                long end = Environment.TickCount + ms;
                while (running && Environment.TickCount < end)
                {
                    try { OpenVR.System.TriggerHapticPulse(index, 0, 3999); } catch (Exception) { return; }
                    Thread.Sleep(5);
                }
            }) { IsBackground = true }.Start();
            Out("{\"ev\":\"haptic\",\"i\":" + index + "}");
        }
        /** Render-Auflösung: value > 0 = fester Wert (0,2…5,0), 0 = zurück auf SteamVR-Automatik */
        static void SetSupersample(float value)
        {
            if (OpenVR.Settings == null) return;
            var se = EVRSettingsError.None;
            if (value <= 0) OpenVR.Settings.SetBool("steamvr", "supersampleManualOverride", false, ref se);
            else
            {
                OpenVR.Settings.SetBool("steamvr", "supersampleManualOverride", true, ref se);
                OpenVR.Settings.SetFloat("steamvr", "supersampleScale", Math.Max(0.2f, Math.Min(5f, value)), ref se);
            }
            Out("{\"ev\":\"ss_set\",\"ok\":" + (se == EVRSettingsError.None ? "true" : "false") + ",\"msg\":" + Q(se.ToString()) + "}");
            ReportDevices();
        }

        // ---------- Controller: SteamVR-Eingabeaktion „Overlay ein/aus“ (in SteamVR → Controller-Belegung änderbar) ----------
        static bool SetupInput()
        {
            try
            {
                string manifest = manifestOverride ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "input", "actions.json");
                if (!File.Exists(manifest)) { Out("{\"ev\":\"input\",\"ok\":false,\"msg\":\"actions.json fehlt\"}"); return false; }
                var e1 = OpenVR.Input.SetActionManifestPath(manifest);
                var e2 = OpenVR.Input.GetActionSetHandle("/actions/nexus", ref actSet);
                var e3 = OpenVR.Input.GetActionHandle("/actions/nexus/in/toggle", ref actToggle);
                OpenVR.Input.GetActionHandle("/actions/nexus/in/handmenu", ref actHand);   // optional
                SetupSpaceInput();
                bindDirty = true;
                bool ok = e1 == EVRInputError.None && e2 == EVRInputError.None && e3 == EVRInputError.None;
                Out("{\"ev\":\"input\",\"ok\":" + (ok ? "true" : "false") + ",\"msg\":" + Q(e1 + "/" + e2 + "/" + e3) + "}");
                return ok;
            }
            catch (Exception e) { Out("{\"ev\":\"input\",\"ok\":false,\"msg\":" + Q(e.Message) + "}"); return false; }
        }

        // ---------- 9.8 eigene Belegung der App: anderes Manifest laden, Belegungs-Dialog von SteamVR öffnen, echte Belegung melden ----------
        /** nur absolute, normalisierte Pfade auf eine vorhandene „actions.json“ */
        static bool ManifestPathOk(string p)
        {
            try { return !string.IsNullOrEmpty(p) && p.Length < 400 && Path.IsPathRooted(p) && Path.GetFileName(p) == "actions.json" && string.Equals(Path.GetFullPath(p), p, StringComparison.OrdinalIgnoreCase) && File.Exists(p); }
            catch (Exception) { return false; }
        }
        static void SetManifest(string path)
        {
            if (!ManifestPathOk(path)) { Out("{\"ev\":\"input_manifest\",\"ok\":false,\"msg\":\"Pfad ungültig oder Datei fehlt\"}"); return; }
            string old = manifestOverride;
            manifestOverride = path;
            bool ok = SetupInput();   // SetActionManifestPath erneut + Handles neu holen
            if (!ok) manifestOverride = old;
            Out("{\"ev\":\"input_manifest\",\"ok\":" + (ok ? "true" : "false") + "}");
        }
        static void OpenBindingUi()
        {
            try
            {
                var e = OpenVR.Input.OpenBindingUI(null, actSet, OpenVR.k_ulInvalidInputValueHandle, true);   // null = diese App; true = auch auf dem Desktop zeigen
                Out("{\"ev\":\"binding_ui\",\"ok\":" + (e == EVRInputError.None ? "true" : "false") + ",\"msg\":" + Q(e.ToString()) + "}");
            }
            catch (Exception e) { Out("{\"ev\":\"binding_ui\",\"ok\":false,\"msg\":" + Q(e.Message) + "}"); }
        }
        static readonly string[] NexusActions = { "toggle", "handmenu", "fly_left", "fly_right", "space_reset", "gravity", "height_up", "height_down", "boost", "turn_left", "turn_right", "snap_left", "snap_right", "walk_left", "walk_right", "move_pause", "mark_save", "mark_go" };
        static string CtrlType(ETrackedControllerRole role)
        {
            uint i = OpenVR.System.GetTrackedDeviceIndexForControllerRole(role);
            return i == OpenVR.k_unTrackedDeviceIndexInvalid ? "" : Prop(i, ETrackedDeviceProperty.Prop_ControllerType_String);
        }
        /** Belegung, die SteamVR wirklich benutzt (auch wenn der Nutzer in SteamVR umbelegt hat) – wird nur bei Änderung gesendet */
        static void ReportBindings()
        {
            try
            {
                var inp = OpenVR.Input;
                if (inp == null || OpenVR.System == null || actSet == 0) return;
                string lt = CtrlType(ETrackedControllerRole.LeftHand), rt = CtrlType(ETrackedControllerRole.RightHand);
                var sb = new StringBuilder("{\"ev\":\"bindings\",\"ctrl\":").Append(Q(rt != "" ? rt : lt)).Append(",\"l\":").Append(Q(lt)).Append(",\"r\":").Append(Q(rt)).Append(",\"list\":[");
                uint size = (uint)Marshal.SizeOf(typeof(InputBindingInfo_t));
                bool firstA = true;
                foreach (var name in NexusActions)
                {
                    ulong h = 0;
                    if (inp.GetActionHandle("/actions/nexus/in/" + name, ref h) != EVRInputError.None || h == 0) continue;
                    var infos = new InputBindingInfo_t[16]; uint n = 0;
                    if (inp.GetActionBindingInfo(h, infos, size, ref n) != EVRInputError.None) n = 0;
                    n = Math.Min(n, 16u);
                    // lesbare Namen („Rechter Controller A-Taste …“) aus den Ursprüngen der Aktion
                    var names = new List<string>();
                    var origins = new ulong[16];
                    if (inp.GetActionOrigins(actSet, h, origins) == EVRInputError.None)
                        foreach (var o in origins)
                        {
                            if (o == 0) continue;
                            var nm = new StringBuilder(256);
                            if (inp.GetOriginLocalizedName(o, nm, 256, (int)EVRInputStringBits.VRInputString_All) == EVRInputError.None) names.Add(nm.ToString());
                        }
                    if (!firstA) sb.Append(','); firstA = false;
                    sb.Append("{\"a\":").Append(Q(name)).Append(",\"b\":[");
                    for (int i = 0; i < n; i++)
                    {
                        if (i > 0) sb.Append(',');
                        sb.Append("{\"dev\":").Append(Q(infos[i].rchDevicePathName)).Append(",\"in\":").Append(Q(infos[i].rchInputPathName))
                          .Append(",\"mode\":").Append(Q(infos[i].rchModeName)).Append(",\"slot\":").Append(Q(infos[i].rchSlotName))
                          .Append(",\"name\":").Append(Q(names.Count == n ? names[i] : "")).Append('}');
                    }
                    sb.Append("]}");
                }
                sb.Append("]}");
                string j = sb.ToString();
                if (j != lastBindJson) { lastBindJson = j; Out(j); }
            }
            catch (Exception e) { Out("{\"ev\":\"bindings_error\",\"msg\":" + Q(e.Message) + "}"); }
        }
        static readonly VRActiveActionSet_t[] sets = new VRActiveActionSet_t[1];
        static void PollInput()
        {
            if (actSet == 0) return;
            sets[0].ulActionSet = actSet;
            if (OpenVR.Input.UpdateActionState(sets, (uint)Marshal.SizeOf(typeof(VRActiveActionSet_t))) != EVRInputError.None) return;
            if (actHand != 0)
            {
                var hm = new InputDigitalActionData_t();
                if (OpenVR.Input.GetDigitalActionData(actHand, ref hm, (uint)Marshal.SizeOf(typeof(InputDigitalActionData_t)), OpenVR.k_ulInvalidInputValueHandle) == EVRInputError.None && hm.bActive && hm.bChanged && hm.bState)
                {
                    if (mode == "off") mode = "wrist";
                    if (!hudVisible) Command("{\"cmd\":\"show\"}");
                    Out("{\"ev\":\"handmenu\"}");
                }
            }
            if (actToggle == 0) return;
            var d = new InputDigitalActionData_t();
            if (OpenVR.Input.GetDigitalActionData(actToggle, ref d, (uint)Marshal.SizeOf(typeof(InputDigitalActionData_t)), OpenVR.k_ulInvalidInputValueHandle) != EVRInputError.None) return;
            if (d.bActive && d.bChanged && d.bState)
            {
                if (mode == "off") mode = "wrist";
                Command("{\"cmd\":\"toggle\"}");
                Out("{\"ev\":\"toggled\",\"v\":" + (hudVisible ? "true" : "false") + "}");
            }
        }

        // ---------- Nur bedienbar, wenn man draufschaut: sonst bekommt VRChat den Laser ----------
        static void GazeCheck()
        {
            var poses = new TrackedDevicePose_t[1];
            OpenVR.System.GetDeviceToAbsoluteTrackingPose(ETrackingUniverseOrigin.TrackingUniverseStanding, 0, poses);
            var p = poses[0].mDeviceToAbsoluteTracking;
            var prm = new VROverlayIntersectionParams_t
            {
                vSource = new HmdVector3_t { v0 = p.m3, v1 = p.m7, v2 = p.m11 },
                vDirection = new HmdVector3_t { v0 = -p.m2, v1 = -p.m6, v2 = -p.m10 },
                eOrigin = ETrackingUniverseOrigin.TrackingUniverseStanding,
            };
            var res = new VROverlayIntersectionResults_t();
            bool look = OpenVR.Overlay.ComputeOverlayIntersection(hud, ref prm, ref res);
            SetInteractive(look);
        }
        static void SetInteractive(bool on)
        {
            if (on == interactive) return;
            interactive = on;
            OpenVR.Overlay.SetOverlayFlag(hud, VROverlayFlags.MakeOverlaysInteractiveIfVisible, on);
            OpenVR.Overlay.SetOverlayAlpha(hud, Math.Max(0.1f, Math.Min(1f, alpha)) * (on ? 1f : 0.55f));
        }

        static void HandleEvent(VREvent_t ev)
        {
            switch ((EVREventType)ev.eventType)
            {
                case EVREventType.VREvent_MouseMove:
                case EVREventType.VREvent_MouseButtonDown:
                case EVREventType.VREvent_MouseButtonUp:
                {
                    string t = ev.eventType == (uint)EVREventType.VREvent_MouseMove ? "move" : ev.eventType == (uint)EVREventType.VREvent_MouseButtonDown ? "down" : "up";
                    // OpenVR zählt y von unten
                    int x = (int)ev.data.mouse.x, y = (int)(curH - ev.data.mouse.y);
                    Out("{\"ev\":\"mouse\",\"t\":\"" + t + "\",\"x\":" + x + ",\"y\":" + y + ",\"b\":" + ev.data.mouse.button + "}");
                    break;
                }
                case EVREventType.VREvent_ScrollSmooth:
                case EVREventType.VREvent_ScrollDiscrete:
                    Out("{\"ev\":\"scroll\",\"dx\":" + ev.data.scroll.xdelta.ToString(System.Globalization.CultureInfo.InvariantCulture) + ",\"dy\":" + ev.data.scroll.ydelta.ToString(System.Globalization.CultureInfo.InvariantCulture) + "}");
                    break;
                case EVREventType.VREvent_DashboardActivated: Out("{\"ev\":\"dashboard\",\"v\":true}"); break;
                case EVREventType.VREvent_DashboardDeactivated: Out("{\"ev\":\"dashboard\",\"v\":false}"); break;
            }
        }

        static void Upload(byte[] bgra, uint w, uint h)
        {
            for (int i = 0; i + 3 < bgra.Length; i += 4) { byte b = bgra[i]; bgra[i] = bgra[i + 2]; bgra[i + 2] = b; }
            var ov = OpenVR.Overlay;
            if (w != curW || h != curH) SetMouseScale(w, h);
            var handle = GCHandle.Alloc(bgra, GCHandleType.Pinned);
            try
            {
                ov.SetOverlayRaw(dash, handle.AddrOfPinnedObject(), w, h, 4);
                if (hudVisible) ov.SetOverlayRaw(hud, handle.AddrOfPinnedObject(), w, h, 4);
            }
            finally { handle.Free(); }
        }

        // Bildrate der VR-Anwendung (VRChat): Abstand zwischen den Bildern, die die App beim Compositor abliefert
        static void ReportFps()
        {
            try
            {
                if (OpenVR.Compositor == null) return;
                uint size = (uint)Marshal.SizeOf(typeof(Compositor_FrameTiming));
                for (int i = 0; i < timings.Length; i++) timings[i].m_nSize = size;
                uint n = OpenVR.Compositor.GetFrameTimings(timings);
                double sum = 0, worst = 0; int cnt = 0;
                for (int i = 0; i < n && i < timings.Length; i++)
                {
                    float ms = timings[i].m_flClientFrameIntervalMs;
                    if (ms > 0.5f && ms < 1000f) { sum += ms; cnt++; if (ms > worst) worst = ms; }
                }
                if (cnt < 5) return;
                double fps = 1000.0 / (sum / cnt), min = 1000.0 / worst;
                var ci = System.Globalization.CultureInfo.InvariantCulture;
                Out("{\"ev\":\"fps\",\"app\":" + fps.ToString("0.0", ci) + ",\"min\":" + min.ToString("0.0", ci) + "}");
            }
            catch (Exception) { }
        }
        static void UploadInfo(byte[] bgra, uint w, uint h)
        {
            for (int i = 0; i + 3 < bgra.Length; i += 4) { byte b = bgra[i]; bgra[i] = bgra[i + 2]; bgra[i + 2] = b; }
            var handle = GCHandle.Alloc(bgra, GCHandleType.Pinned);
            try { OpenVR.Overlay.SetOverlayRaw(info, handle.AddrOfPinnedObject(), w, h, 4); }
            finally { handle.Free(); }
        }
        // HUD: neben dem Arm-Fenster (gleiche Hand, weiter Richtung Ellbogen) oder unten im Blickfeld (am Kopf)
        static void ApplyInfo()
        {
            var ov = OpenVR.Overlay;
            if (!infoOn) { ov.HideOverlay(info); return; }
            ov.SetOverlayWidthInMeters(info, Math.Max(0.1f, Math.Min(1.5f, infoWidth)));
            ov.SetOverlayAlpha(info, Math.Max(0.1f, Math.Min(1f, infoAlpha)));
            if (infoPlace == "head")
            {
                // fest am Headset: X/Y-Versatz, Abstand nach vorn (−Z) und Neigung um die X-Achse
                double t = infoTilt * Math.PI / 180; float c = (float)Math.Cos(t), s = (float)Math.Sin(t);
                float dz = Math.Max(0.2f, Math.Min(4f, infoZ));
                var m = M(1, 0, 0, infoX, 0, c, -s, infoY, 0, s, c, -dz);
                ov.SetOverlayTransformTrackedDeviceRelative(info, 0, ref m);
            }
            else
            {
                uint dev = OpenVR.System.GetTrackedDeviceIndexForControllerRole(hand == "right" ? ETrackedControllerRole.RightHand : ETrackedControllerRole.LeftHand);
                if (dev == OpenVR.k_unTrackedDeviceIndexInvalid) dev = 0;
                double a = -tilt * Math.PI / 180; float c = (float)Math.Cos(a), s = (float)Math.Sin(a);
                float side = hand == "right" ? -offX : offX;
                var m = M(1, 0, 0, side, 0, c, -s, offY + 0.05f, 0, s, c, Math.Max(0f, infoArm));
                ov.SetOverlayTransformTrackedDeviceRelative(info, dev, ref m);
            }
            ov.ShowOverlay(info);
        }

        static void SetMouseScale(uint w, uint h)
        {
            curW = w; curH = h;
            var scale = new HmdVector2_t { v0 = w, v1 = h };
            OpenVR.Overlay.SetOverlayMouseScale(dash, ref scale);
            OpenVR.Overlay.SetOverlayMouseScale(hud, ref scale);
        }

        static string Str(string json, string key) { var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\"([^\"]*)\""); return m.Success ? m.Groups[1].Value : null; }
        /** wie Str, aber mit aufgelösten JSON-Maskierungen (\\ \" \/) – für Dateipfade */
        static string StrU(string json, string key)
        {
            var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
            return m.Success ? Regex.Replace(m.Groups[1].Value, "\\\\(.)", "$1") : null;
        }
        static float? Num(string json, string key) { var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(-?[0-9.]+)"); return m.Success ? float.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture) : (float?)null; }

        static void Command(string json)
        {
            var ov = OpenVR.Overlay;
            string cmd = Str(json, "cmd");
            if (cmd == "mode")
            {
                mode = Str(json, "mode") ?? mode;
                hand = Str(json, "hand") ?? hand;
                width = Num(json, "width") ?? width;
                alpha = Num(json, "alpha") ?? alpha;
                distance = Num(json, "distance") ?? distance;
                tilt = Num(json, "tilt") ?? tilt;
                offX = Num(json, "ox") ?? offX; offY = Num(json, "oy") ?? offY; offZ = Num(json, "oz") ?? offZ;
                frontY = Num(json, "fy") ?? frontY;
                var g = Num(json, "gaze");
                if (g.HasValue) { gaze = g.Value > 0; if (!gaze) SetInteractive(true); }   // 3.8.4: aus = immer bedienbar (vorher wechselte es bei jedem Befehl)
                ApplyLayout();
                if (infoOn) ApplyInfo();
            }
            else if (cmd == "show" || (cmd == "toggle" && !hudVisible)) { hudVisible = mode != "off"; ApplyLayout(); if (hudVisible) ov.ShowOverlay(hud); }
            else if (cmd == "hide" || cmd == "toggle") { hudVisible = false; ov.HideOverlay(hud); }
            else if (cmd == "quit") running = false;
            else if (cmd == "space") { SpaceCommand(json); return; }
            else if (cmd == "space_reset") { SpaceReset(); return; }
            else if (cmd == "space_mark_save") { MarkSave(); return; }   // 9.8
            else if (cmd == "space_mark_go") { MarkGo(); return; }
            else if (cmd == "space_pause") { TogglePause(); return; }
            else if (cmd == "input_manifest") { SetManifest(StrU(json, "path")); return; }
            else if (cmd == "binding_ui") { OpenBindingUi(); return; }
            else if (cmd == "devices") { ReportDevices(); return; }   // 9.0 SteamVR-Werkzeuge
            else if (cmd == "haptic") { Haptic((uint)(Num(json, "index") ?? 0), (int)(Num(json, "ms") ?? 600)); return; }
            else if (cmd == "ss") { SetSupersample(Num(json, "value") ?? 0); return; }
            else if (cmd == "area_get") { AreaGet(Str(json, "id") ?? ""); return; }   // 9.0 Spielbereich-Profile
            else if (cmd == "area_set") { AreaSet(json); return; }
            else if (cmd == "find") { FindStart((uint)Math.Max(0f, Num(json, "index") ?? 0f), (int)(Num(json, "ms") ?? 6000)); return; }
            else if (cmd == "info")
            {
                var on = Num(json, "show"); if (on.HasValue) infoOn = on.Value > 0;
                infoPlace = Str(json, "place") ?? infoPlace;
                hand = Str(json, "hand") ?? hand;
                infoWidth = Num(json, "width") ?? infoWidth;
                infoAlpha = Num(json, "alpha") ?? infoAlpha;
                infoX = Num(json, "hx") ?? infoX; infoY = Num(json, "hy") ?? infoY; infoZ = Num(json, "hz") ?? infoZ;
                infoTilt = Num(json, "htilt") ?? infoTilt; infoArm = Num(json, "harm") ?? infoArm;
                ApplyInfo();
                return;
            }
            Out("{\"ev\":\"visible\",\"v\":" + (hudVisible ? "true" : "false") + ",\"mode\":" + Q(mode) + "}");
        }

        // =====================================================================================================
        // 3.3 VR-Bewegung (eigene Umsetzung): Space Flight (verschieben), Space Turn (drehen), Space Walk (Pitch/Roll/Yaw)
        // Prinzip: Die „Standing Zero Pose“ von SteamVR (Nullpunkt des Spielbereichs im Roh-Tracking) wird verändert
        // und als Live-Konfiguration übernommen. Alle Bewegungen „greifen die Welt“: der gegriffene Punkt bleibt an der Hand.
        // Der Ursprungs-Nullpunkt wird gemerkt (und an die App gemeldet) – Zurücksetzen und Beenden stellen ihn wieder her.
        // =====================================================================================================
        static bool spOn, spLegacy, flyOn = true, turnOn, walkOn, grav, lockX, lockY, lockZ, turnInv, walkInv, walkMom, lockP, lockR, lockYw;
        static string flyHand = "both";
        static float flyMul = 1f, gAcc = 9.8f, turnMul = 1f, turnSmooth = 0.5f, turnStep = 0f, walkMul = 1f, walkSmooth = 0.5f;
        static HmdMatrix34_t zOrig, zCur; static bool haveOrig, spDirty, spMoved;
        static ulong aFlyL, aFlyR, aTurnL, aTurnR, aWalkL, aWalkR, aReset, aGrav;
        // 9.8 neue Aktionen: Sofortdrehung, Boden heben/senken, Boost, Pause, Position merken / zurück
        static ulong aSnapL, aSnapR, aHUp, aHDown, aBoost, aPause, aMarkSave, aMarkGo;
        static float snapDeg = 45f, heightSpd = 0.5f, boostMul = 3f;
        static bool spPaused, haveMark, prevSnapL, prevSnapR, prevPause, prevMarkSave, prevMarkGo, bindDirty;
        static HmdMatrix34_t zMark;
        static string manifestOverride;
        static long lastBind;
        static string lastBindJson = "";
        static int flyDev = -1, turnDev = -1, walkDev = -1;
        static float[] flyPrev = new float[3], vel = new float[3], walkPrevR = new float[9], walkVel = new float[3];
        static float turnPrevAng, turnPending, walkPend0, walkPend1, walkPend2;
        static bool prevReset, prevGrav;
        static long spLast, spReport;
        static string spLastJson = "";
        static readonly TrackedDevicePose_t[] rawPoses = new TrackedDevicePose_t[OpenVR.k_unMaxTrackedDeviceCount];

        static void SetupSpaceInput()
        {
            OpenVR.Input.GetActionHandle("/actions/nexus/in/fly_left", ref aFlyL);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/fly_right", ref aFlyR);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/turn_left", ref aTurnL);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/turn_right", ref aTurnR);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/walk_left", ref aWalkL);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/walk_right", ref aWalkR);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/space_reset", ref aReset);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/gravity", ref aGrav);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/snap_left", ref aSnapL);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/snap_right", ref aSnapR);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/height_up", ref aHUp);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/height_down", ref aHDown);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/boost", ref aBoost);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/move_pause", ref aPause);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/mark_save", ref aMarkSave);
            OpenVR.Input.GetActionHandle("/actions/nexus/in/mark_go", ref aMarkGo);
        }
        static bool Dig(ulong h)
        {
            if (h == 0) return false;
            var d = new InputDigitalActionData_t();
            return OpenVR.Input.GetDigitalActionData(h, ref d, (uint)Marshal.SizeOf(typeof(InputDigitalActionData_t)), OpenVR.k_ulInvalidInputValueHandle) == EVRInputError.None && d.bActive && d.bState;
        }
        static ulong Buttons(uint dev)
        {
            if (dev == OpenVR.k_unTrackedDeviceIndexInvalid) return 0;
            var st = new VRControllerState_t();
            return OpenVR.System.GetControllerState(dev, ref st, (uint)Marshal.SizeOf(typeof(VRControllerState_t))) ? st.ulButtonPressed : 0;
        }
        const int BtnMenu = 1, BtnGrip = 2, BtnA = 7, BtnPad = 32;
        static bool Has(ulong mask, int bit) => (mask & (1UL << bit)) != 0;

        static float[] Pos(HmdMatrix34_t m) => new[] { m.m3, m.m7, m.m11 };
        static float[] Rot(HmdMatrix34_t m) => new[] { m.m0, m.m1, m.m2, m.m4, m.m5, m.m6, m.m8, m.m9, m.m10 };
        /** Drehung r (3×3, Zeilen) um den Punkt p auf die Pose z anwenden: z' = [r | p − r·p] · z */
        static HmdMatrix34_t RotateAbout(HmdMatrix34_t z, float[] r, float[] p)
        {
            float[] zr = Rot(z), zt = Pos(z), o = new float[12];
            for (int i = 0; i < 3; i++)
            {
                for (int j = 0; j < 3; j++) o[i * 4 + j] = r[i * 3] * zr[j] + r[i * 3 + 1] * zr[3 + j] + r[i * 3 + 2] * zr[6 + j];
                float rp = r[i * 3] * p[0] + r[i * 3 + 1] * p[1] + r[i * 3 + 2] * p[2];
                float rt = r[i * 3] * zt[0] + r[i * 3 + 1] * zt[1] + r[i * 3 + 2] * zt[2];
                o[i * 4 + 3] = rt + p[i] - rp;
            }
            return M(o[0], o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8], o[9], o[10], o[11]);
        }
        /** Drehung um die Achse a (Einheitsvektor) mit Winkel w – Rodrigues */
        static float[] AxisRot(float[] a, float w)
        {
            float c = (float)Math.Cos(w), s = (float)Math.Sin(w), t = 1 - c, x = a[0], y = a[1], z = a[2];
            return new[] { t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c };
        }
        static float[] Mul3(float[] a, float[] b)
        {
            var o = new float[9];
            for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
            return o;
        }
        static float[] T3(float[] a) => new[] { a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8] };
        static float Dot(float[] a, float[] b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        static float Wrap(float a) { while (a > Math.PI) a -= (float)(2 * Math.PI); while (a < -Math.PI) a += (float)(2 * Math.PI); return a; }

        static bool SpaceCapture()
        {
            if (haveOrig) return true;
            var cs = OpenVR.ChaperoneSetup;
            if (cs == null) return false;
            cs.RevertWorkingCopy();
            if (!cs.GetWorkingStandingZeroPoseToRawTrackingPose(ref zOrig)) return false;
            haveOrig = true; zCur = zOrig;
            return true;
        }
        /** erste Bewegung: Ursprung an die App melden (wird dort gespeichert, falls der Helfer abstürzt) */
        static void MarkMoved()
        {
            if (spMoved) return;
            spMoved = true;
            var ci = System.Globalization.CultureInfo.InvariantCulture;
            var o = Rot(zOrig); var t = Pos(zOrig);
            Out("{\"ev\":\"space_orig\",\"m\":\"" + string.Join(",", new[] { o[0], o[1], o[2], t[0], o[3], o[4], o[5], t[1], o[6], o[7], o[8], t[2] }.Select(v => v.ToString("R", ci))) + "\"}");
        }
        static void SpaceApply()
        {
            if (!spDirty) return;
            spDirty = false;
            var cs = OpenVR.ChaperoneSetup;
            if (cs == null) return;
            cs.SetWorkingStandingZeroPoseToRawTrackingPose(ref zCur);
            cs.CommitWorkingCopy(EChaperoneConfigFile.Live);
        }
        static void SpaceReset()
        {
            if (!haveOrig) return;
            zCur = zOrig; spDirty = true; spMoved = false;
            vel[0] = vel[1] = vel[2] = 0; walkVel[0] = walkVel[1] = walkVel[2] = 0; turnPending = 0;
            SpaceApply();
            Out("{\"ev\":\"space_reset\"}");
        }

        /** 9.8 Pause: alle Bewegungen anhalten/fortsetzen (Position bleibt, Zurücksetzen und Marken gehen weiter) */
        static void TogglePause()
        {
            if (!spOn) return;
            spPaused = !spPaused;
            Out("{\"ev\":\"space_pause\",\"v\":" + (spPaused ? "true" : "false") + "}");
        }
        /** 9.8 aktuelle Lage des Spielbereichs merken (nur hier im Speicher) */
        static void MarkSave()
        {
            if (!spOn || !SpaceCapture()) return;
            zMark = zCur; haveMark = true;
            Out("{\"ev\":\"space_mark\",\"have\":true}");
        }
        /** 9.8 zur gemerkten Lage zurück (wie Zurücksetzen, nur mit der Marke als Ziel) */
        static void MarkGo()
        {
            if (!spOn || !haveMark || !SpaceCapture()) return;
            zCur = zMark; spDirty = true;
            vel[0] = vel[1] = vel[2] = 0; walkVel[0] = walkVel[1] = walkVel[2] = 0; turnPending = 0; walkPend0 = walkPend1 = walkPend2 = 0;
            MarkMoved(); SpaceApply();
        }

        static void SpaceTick()
        {
            long now = Environment.TickCount;
            float dt = spLast == 0 ? 0.011f : Math.Max(0.001f, Math.Min(0.1f, (now - spLast) / 1000f));
            spLast = now;
            if (!spOn || !(flyOn || turnOn || walkOn)) { flyDev = turnDev = walkDev = -1; return; }
            if (!SpaceCapture()) return;
            uint left = OpenVR.System.GetTrackedDeviceIndexForControllerRole(ETrackedControllerRole.LeftHand);
            uint right = OpenVR.System.GetTrackedDeviceIndexForControllerRole(ETrackedControllerRole.RightHand);
            bool fL, fR, tL, tR, wL, wR, rs, gv, sL = false, sR = false, hU = false, hD = false, bo = false, pa = false, ms = false, mg = false;
            if (spLegacy)
            {
                ulong bl = Buttons(left), br = Buttons(right);
                fL = Has(bl, BtnGrip); fR = Has(br, BtnGrip);
                tL = Has(bl, BtnA); tR = false; wL = false; wR = Has(br, BtnA);
                rs = Has(bl, BtnPad) && Has(bl, BtnMenu); gv = Has(br, BtnPad) && Has(br, BtnMenu);
            }
            else
            {
                fL = Dig(aFlyL); fR = Dig(aFlyR); tL = Dig(aTurnL); tR = Dig(aTurnR); wL = Dig(aWalkL); wR = Dig(aWalkR); rs = Dig(aReset); gv = Dig(aGrav);
                sL = Dig(aSnapL); sR = Dig(aSnapR); hU = Dig(aHUp); hD = Dig(aHDown); bo = Dig(aBoost); pa = Dig(aPause); ms = Dig(aMarkSave); mg = Dig(aMarkGo);   // Legacy: nur über die App-Knöpfe
            }
            if (flyHand == "left") fR = false; else if (flyHand == "right") fL = false;
            if (rs && !prevReset) SpaceReset();
            if (gv && !prevGrav && flyOn) { grav = !grav; Out("{\"ev\":\"gravity\",\"v\":" + (grav ? "true" : "false") + "}"); }
            prevReset = rs; prevGrav = gv;
            bool eSnapL = sL && !prevSnapL, eSnapR = sR && !prevSnapR;
            if (pa && !prevPause) TogglePause();
            if (ms && !prevMarkSave) MarkSave();
            if (mg && !prevMarkGo) MarkGo();
            prevSnapL = sL; prevSnapR = sR; prevPause = pa; prevMarkSave = ms; prevMarkGo = mg;
            if (spPaused)
            {
                // pausiert: nichts bewegen, Greif-Zustände zurücksetzen (kein Sprung beim Fortsetzen)
                flyDev = turnDev = walkDev = -1; vel[0] = vel[1] = vel[2] = 0; walkVel[0] = walkVel[1] = walkVel[2] = 0; turnPending = 0; walkPend0 = walkPend1 = walkPend2 = 0;
                SpaceApply();
                if (now - spReport > 250) { spReport = now; SpaceReport(); }
                return;
            }

            OpenVR.System.GetDeviceToAbsoluteTrackingPose(ETrackingUniverseOrigin.TrackingUniverseRawAndUncalibrated, 0, rawPoses);
            float[] hmd = Pos(rawPoses[0].mDeviceToAbsoluteTracking);
            float[] zr = Rot(zCur);
            float[] ax = { zr[0], zr[3], zr[6] }, up = { zr[1], zr[4], zr[7] }, fw = { zr[2], zr[5], zr[8] };   // Achsen des Spielbereichs im Roh-Tracking

            // ---------- 🚀 Space Flight ----------
            int fd = !flyOn ? -1 : fL && left != OpenVR.k_unTrackedDeviceIndexInvalid ? (int)left : fR && right != OpenVR.k_unTrackedDeviceIndexInvalid ? (int)right : -1;
            if (fd >= 0 && rawPoses[fd].bPoseIsValid)
            {
                float[] p = Pos(rawPoses[fd].mDeviceToAbsoluteTracking);
                if (flyDev == fd)
                {
                    float[] d = { p[0] - flyPrev[0], p[1] - flyPrev[1], p[2] - flyPrev[2] };
                    // Achsensperre im Spielbereich (X/Y/Z wie in VRChat), nicht im Roh-Tracking
                    float dx = lockX ? 0 : Dot(d, ax), dy = lockY ? 0 : Dot(d, up), dz = lockZ ? 0 : Dot(d, fw);
                    float mulNow = flyMul * (bo ? boostMul : 1f);   // 9.8 Boost: Multiplikator, solange die Taste gehalten wird
                    for (int i = 0; i < 3; i++) { d[i] = (ax[i] * dx + up[i] * dy + fw[i] * dz) * mulNow; vel[i] = vel[i] * 0.6f + d[i] / dt * 0.4f; }
                    zCur.m3 += d[0]; zCur.m7 += d[1]; zCur.m11 += d[2];
                    if (d[0] != 0 || d[1] != 0 || d[2] != 0) { spDirty = true; MarkMoved(); }
                }
                flyPrev = p; flyDev = fd;
            }
            else
            {
                flyDev = -1;
                if (flyOn && grav && spMoved)
                {
                    // Höhe gegenüber dem Ursprung entlang „oben“: < 0 heißt „ich schwebe“ → zurück zum Boden fallen
                    float[] off = { zCur.m3 - zOrig.m3, zCur.m7 - zOrig.m7, zCur.m11 - zOrig.m11 };
                    float h = Dot(off, up), vu = Dot(vel, up);
                    float fric = (float)Math.Exp(-1.5 * dt);
                    for (int i = 0; i < 3; i++) vel[i] = (vel[i] - up[i] * vu) * fric;   // waagerecht ausrollen
                    if (h < -0.001f) vu += gAcc * dt; else vu = 0;
                    float step = vu * dt;
                    if (h + step > 0) step = -h;   // landen, nicht durch den Boden
                    bool any = false;
                    for (int i = 0; i < 3; i++) { float m = vel[i] * dt + up[i] * step; if (Math.Abs(m) > 1e-6f) any = true; }
                    if (any)
                    {
                        zCur.m3 += vel[0] * dt + up[0] * step; zCur.m7 += vel[1] * dt + up[1] * step; zCur.m11 += vel[2] * dt + up[2] * step;
                        for (int i = 0; i < 3; i++) vel[i] += up[i] * (h + step >= 0 ? 0 : vu);
                        spDirty = true;
                    }
                }
                else { vel[0] = vel[1] = vel[2] = 0; }
            }

            // ---------- 9.8 Boden heben/senken: der Spielbereich wandert entlang „oben“ (Achsensperre gilt hier nicht – die Tasten sind eine bewusste Eingabe) ----------
            if (flyOn && (hU ^ hD))
            {
                float dh = (hU ? -1f : 1f) * heightSpd * dt;   // Boden hoch = Spielbereich nach unten, wie beim Greifen: „Welt nach unten ziehen“
                zCur.m3 += up[0] * dh; zCur.m7 += up[1] * dh; zCur.m11 += up[2] * dh;
                spDirty = true; MarkMoved();
            }

            // ---------- 🔄 Space Turn (Gieren um die Kopfposition) ----------
            int td = !turnOn ? -1 : tL && left != OpenVR.k_unTrackedDeviceIndexInvalid ? (int)left : tR && right != OpenVR.k_unTrackedDeviceIndexInvalid ? (int)right : -1;
            if (td >= 0 && rawPoses[td].bPoseIsValid)
            {
                float[] p = Pos(rawPoses[td].mDeviceToAbsoluteTracking), v = { p[0] - hmd[0], p[1] - hmd[1], p[2] - hmd[2] };
                float ang = (float)Math.Atan2(Dot(v, ax), Dot(v, fw));
                if (turnDev == td) turnPending += Wrap(ang - turnPrevAng) * turnMul * (turnInv ? -1 : 1);   // „Welt greifen“: die Welt dreht mit der Hand
                turnPrevAng = ang; turnDev = td;
            }
            else turnDev = -1;
            if (Math.Abs(turnPending) > 1e-5f)
            {
                float apply;
                if (turnStep > 0.5f) { float st = turnStep * (float)Math.PI / 180f; apply = Math.Abs(turnPending) >= st ? Math.Sign(turnPending) * st : 0; }
                else { apply = turnPending * (1 - Math.Min(0.95f, turnSmooth)); if (Math.Abs(turnPending) < 1e-4f) apply = turnPending; }
                if (apply != 0) { zCur = RotateAbout(zCur, AxisRot(up, apply), hmd); turnPending -= apply; spDirty = true; MarkMoved(); }
                if (turnDev < 0 && turnStep > 0.5f && Math.Abs(turnPending) < turnStep * Math.PI / 180f) turnPending = 0;   // Rest unter einer Stufe verwerfen
            }

            // ---------- 9.8 Sofortdrehung (steigende Flanke): um die Kopfposition, rechts = im Uhrzeigersinn von oben gesehen ----------
            if (turnOn && (eSnapL ^ eSnapR))
            {
                float w = (eSnapR ? 1f : -1f) * snapDeg * (float)Math.PI / 180f;
                zCur = RotateAbout(zCur, AxisRot(up, w), hmd);
                spDirty = true; MarkMoved();
            }

            // ---------- 🧭 Space Walk (Pitch / Roll / Yaw nach der Handdrehung) ----------
            int wd = !walkOn ? -1 : wR && right != OpenVR.k_unTrackedDeviceIndexInvalid ? (int)right : wL && left != OpenVR.k_unTrackedDeviceIndexInvalid ? (int)left : -1;
            float pp = 0, yy = 0, rr = 0;
            if (wd >= 0 && rawPoses[wd].bPoseIsValid)
            {
                float[] hr = Rot(rawPoses[wd].mDeviceToAbsoluteTracking);
                if (walkDev == wd)
                {
                    // Änderung der Handdrehung, ausgedrückt in den Achsen des Spielbereichs
                    float[] dR = Mul3(T3(zr), Mul3(Mul3(hr, T3(walkPrevR)), zr));
                    pp = (dR[7] - dR[5]) / 2; yy = (dR[2] - dR[6]) / 2; rr = (dR[3] - dR[1]) / 2;
                    float k = walkMul * (walkInv ? -1 : 1);   // „Welt greifen“: die Welt folgt der Handdrehung
                    pp *= k; yy *= k; rr *= k;
                    if (lockP) pp = 0; if (lockR) rr = 0; if (lockYw) yy = 0;
                    walkVel[0] = pp / dt; walkVel[1] = yy / dt; walkVel[2] = rr / dt;
                }
                walkPrevR = hr; walkDev = wd;
            }
            else
            {
                walkDev = -1;
                if (walkMom && (Math.Abs(walkVel[0]) + Math.Abs(walkVel[1]) + Math.Abs(walkVel[2]) > 0.01f))
                {
                    float f = (float)Math.Exp(-1.2 * dt);
                    for (int i = 0; i < 3; i++) walkVel[i] *= f;
                    pp = walkVel[0] * dt; yy = walkVel[1] * dt; rr = walkVel[2] * dt;
                }
                else walkVel[0] = walkVel[1] = walkVel[2] = 0;
            }
            walkPend0 += pp; walkPend1 += yy; walkPend2 += rr;
            float sm = 1 - Math.Min(0.95f, walkSmooth);
            float ap = walkPend0 * sm, ay = walkPend1 * sm, ar = walkPend2 * sm;
            if (Math.Abs(ap) + Math.Abs(ay) + Math.Abs(ar) > 1e-6f)
            {
                walkPend0 -= ap; walkPend1 -= ay; walkPend2 -= ar;
                float[] r = Mul3(Mul3(AxisRot(ax, ap), AxisRot(up, ay)), AxisRot(fw, ar));
                zCur = RotateAbout(zCur, r, hmd);
                spDirty = true; MarkMoved();
            }

            SpaceApply();
            if (now - spReport > 250) { spReport = now; SpaceReport(); }
        }
        /** Versatz und Drehung gegenüber dem Ursprung an die App melden (nur bei Änderung) */
        static void SpaceReport()
        {
            if (!haveOrig) return;
            float[] o = Rot(zOrig), c = Rot(zCur), d = { zCur.m3 - zOrig.m3, zCur.m7 - zOrig.m7, zCur.m11 - zOrig.m11 };
            float[] ax = { o[0], o[3], o[6] }, up = { o[1], o[4], o[7] }, fw = { o[2], o[5], o[8] };
            float[] rel = Mul3(T3(o), c);   // Drehung relativ zum Ursprung (in seinen Achsen)
            double yaw = Math.Atan2(rel[2], rel[8]) * 180 / Math.PI, pitch = Math.Asin(Math.Max(-1, Math.Min(1, -rel[5]))) * 180 / Math.PI, roll = Math.Atan2(rel[3], rel[4]) * 180 / Math.PI;
            var ci = System.Globalization.CultureInfo.InvariantCulture;
            string j = "{\"ev\":\"space\",\"x\":" + (-Dot(d, ax)).ToString("0.00", ci) + ",\"y\":" + (-Dot(d, up)).ToString("0.00", ci) + ",\"z\":" + (-Dot(d, fw)).ToString("0.00", ci)
                + ",\"yaw\":" + yaw.ToString("0", ci) + ",\"pitch\":" + pitch.ToString("0", ci) + ",\"roll\":" + roll.ToString("0", ci) + ",\"grav\":" + (grav ? "true" : "false")
                + ",\"drag\":" + (flyDev >= 0 || turnDev >= 0 || walkDev >= 0 ? "true" : "false") + "}";
            if (j != spLastJson) { spLastJson = j; Out(j); }
        }
        static void SpaceCommand(string json)
        {
            bool B(string k, bool d) { var v = Num(json, k); return v.HasValue ? v.Value > 0 : d; }
            spOn = B("on", spOn); spLegacy = B("legacy", spLegacy);
            flyOn = B("fly", flyOn); flyHand = Str(json, "hand") ?? flyHand; flyMul = Math.Max(0.1f, Math.Min(5f, Num(json, "flymul") ?? flyMul));
            grav = B("grav", grav); gAcc = Math.Max(1f, Math.Min(30f, Num(json, "g") ?? gAcc)); lockX = B("lx", lockX); lockY = B("ly", lockY); lockZ = B("lz", lockZ);
            turnOn = B("turn", turnOn); turnMul = Math.Max(0.1f, Math.Min(4f, Num(json, "tmul") ?? turnMul)); turnSmooth = Math.Max(0f, Math.Min(0.95f, Num(json, "tsmooth") ?? turnSmooth));
            turnStep = Math.Max(0f, Math.Min(90f, Num(json, "tstep") ?? turnStep)); turnInv = B("tinv", turnInv);
            snapDeg = Math.Max(5f, Math.Min(180f, Num(json, "tsnap") ?? snapDeg)); heightSpd = Math.Max(0.05f, Math.Min(2f, Num(json, "hspd") ?? heightSpd)); boostMul = Math.Max(1f, Math.Min(5f, Num(json, "boost") ?? boostMul));
            walkOn = B("walk", walkOn); walkMul = Math.Max(0.1f, Math.Min(4f, Num(json, "wmul") ?? walkMul)); walkSmooth = Math.Max(0f, Math.Min(0.95f, Num(json, "wsmooth") ?? walkSmooth));
            walkMom = B("wmom", walkMom); walkInv = B("winv", walkInv); lockP = B("lp", lockP); lockR = B("lr", lockR); lockYw = B("lyaw", lockYw);
            // gemerkter Ursprung aus der App (überlebt Abstürze): nur übernehmen, solange hier noch nichts bewegt wurde
            string orig = Str(json, "orig");
            if (!string.IsNullOrEmpty(orig) && !spMoved)
            {
                var p = orig.Split(',');
                if (p.Length == 12)
                {
                    var f = new float[12]; bool ok = true;
                    for (int i = 0; i < 12; i++) ok &= float.TryParse(p[i], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out f[i]);
                    if (ok) { zOrig = M(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8], f[9], f[10], f[11]); haveOrig = true; var cs = OpenVR.ChaperoneSetup; if (cs != null) { cs.RevertWorkingCopy(); cs.GetWorkingStandingZeroPoseToRawTrackingPose(ref zCur); } spMoved = true; }
                }
            }
            if (!spOn && spMoved) SpaceReset();
            if (!spOn && spPaused) { spPaused = false; Out("{\"ev\":\"space_pause\",\"v\":false}"); }
            Out("{\"ev\":\"space_cfg\",\"on\":" + (spOn ? "true" : "false") + "}");
        }

        static HmdMatrix34_t M(float m0, float m1, float m2, float m3, float m4, float m5, float m6, float m7, float m8, float m9, float m10, float m11) =>
            new HmdMatrix34_t { m0 = m0, m1 = m1, m2 = m2, m3 = m3, m4 = m4, m5 = m5, m6 = m6, m7 = m7, m8 = m8, m9 = m9, m10 = m10, m11 = m11 };

        static void ApplyLayout()
        {
            var ov = OpenVR.Overlay;
            ov.SetOverlayWidthInMeters(hud, Math.Max(0.1f, Math.Min(3f, width)));
            ov.SetOverlayAlpha(hud, Math.Max(0.1f, Math.Min(1f, alpha)) * (interactive ? 1f : 0.55f));
            ov.SetOverlayAlpha(dash, 1f);
            if (mode == "wrist")
            {
                uint dev = OpenVR.System.GetTrackedDeviceIndexForControllerRole(hand == "right" ? ETrackedControllerRole.RightHand : ETrackedControllerRole.LeftHand);
                if (dev == OpenVR.k_unTrackedDeviceIndexInvalid) dev = 0;
                // leicht über dem Handgelenk, zum Gesicht geneigt (Drehung um X)
                double a = -tilt * Math.PI / 180; float c = (float)Math.Cos(a), s = (float)Math.Sin(a);
                float side = hand == "right" ? -offX : offX;
                var m = M(1, 0, 0, side, 0, c, -s, offY, 0, s, c, offZ);
                ov.SetOverlayTransformTrackedDeviceRelative(hud, dev, ref m);
            }
            else if (mode == "front")
            {
                var poses = new TrackedDevicePose_t[1];
                OpenVR.System.GetDeviceToAbsoluteTrackingPose(ETrackingUniverseOrigin.TrackingUniverseStanding, 0, poses);
                var p = poses[0].mDeviceToAbsoluteTracking;
                float fx = -p.m2, fz = -p.m10, len = (float)Math.Sqrt(fx * fx + fz * fz);
                if (len < 0.001f) { fx = 0; fz = -1; len = 1; }
                fx /= len; fz /= len;
                // Overlay-Vorderseite (+Z) zeigt zum Kopf
                float sn = -fx, cs = -fz;
                var m = M(cs, 0, sn, p.m3 + fx * distance, 0, 1, 0, p.m7 + frontY, -sn, 0, cs, p.m11 + fz * distance);
                ov.SetOverlayTransformAbsolute(hud, ETrackingUniverseOrigin.TrackingUniverseStanding, ref m);
            }
            if (mode == "off" || !hudVisible) ov.HideOverlay(hud);
        }

        static void ReadInput()
        {
            var s = Console.OpenStandardInput();
            var head = new byte[5];
            try
            {
                while (running)
                {
                    if (!ReadAll(s, head, 5)) break;
                    int len = BitConverter.ToInt32(head, 1);
                    if (len < 0 || len > 64 * 1024 * 1024) break;
                    var data = new byte[len];
                    if (!ReadAll(s, data, len)) break;
                    if (head[0] == 1 && len >= 8)
                    {
                        uint w = BitConverter.ToUInt32(data, 0), h = BitConverter.ToUInt32(data, 4);
                        if (w * h * 4 != len - 8) continue;
                        var px = new byte[len - 8];
                        Buffer.BlockCopy(data, 8, px, 0, px.Length);
                        lock (Lock) { frame = px; fw = w; fh = h; frameNew = true; }
                    }
                    else if (head[0] == 3 && len >= 8)
                    {
                        uint w = BitConverter.ToUInt32(data, 0), h = BitConverter.ToUInt32(data, 4);
                        if (w * h * 4 != len - 8) continue;
                        var px = new byte[len - 8];
                        Buffer.BlockCopy(data, 8, px, 0, px.Length);
                        lock (Lock) { infoFrame = px; iw = w; ih = h; infoNew = true; }
                    }
                    else if (head[0] == 2)
                    {
                        string txt = Encoding.UTF8.GetString(data);
                        lock (Lock) { pendingCmd = pendingCmd == null ? txt : pendingCmd + "\n" + txt; }
                    }
                }
            }
            catch (Exception) { }
            running = false;    // App beendet → Overlay schließen
        }

        static bool ReadAll(Stream s, byte[] buf, int n)
        {
            int got = 0;
            while (got < n) { int r = s.Read(buf, got, n - got); if (r <= 0) return false; got += r; }
            return true;
        }
    }
}
